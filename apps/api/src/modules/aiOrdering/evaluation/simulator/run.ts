/**
 * One simulated conversation: an LLM guest working through a goal against the
 * assistant, until it ends, gives up, or code stops it.
 *
 * The guest model plays the guest: it types plain text, answers a proposal
 * card with marker lines (accept, pick an option), and writes an ending marker
 * (submit the order, or end) when it is done, which ends the conversation in
 * that turn. Code plays the card's UI: it blocks what the real card would
 * block, translates names to ids, and presses. Code does not decide proposals.
 * It also presses an option button when a reply matches its label. A rule left
 * to the prompt is a rule a model at temperature 0 breaks the same way every
 * run.
 */

import {
  AIMessage,
  HumanMessage,
  SystemMessage,
} from '@langchain/core/messages';
import {
  oneOffTaskNumber,
  renderSimulatorBrief,
} from '@src/modules/aiOrdering/evaluation/simulator/brief';
import {
  buildProposalCard,
  checkCardAction,
} from '@src/modules/aiOrdering/evaluation/simulator/card';
import { createCardStyles } from '@src/modules/aiOrdering/evaluation/simulator/cardStyle';
import {
  SimulatorConversationFull,
  SimulatorDecisionRefused,
} from '@src/modules/aiOrdering/evaluation/simulator/errors';
import {
  diffGoalCart,
  shownGoalCart,
} from '@src/modules/aiOrdering/evaluation/simulator/goalDiff';
import { createSimulatorMenu } from '@src/modules/aiOrdering/evaluation/simulator/menu';
import { parseSimulatorReply } from '@src/modules/aiOrdering/evaluation/simulator/output';
import { ownCartLines } from '@src/modules/aiOrdering/evaluation/simulator/ownCart';
import { toTraceMessage } from '@src/modules/aiOrdering/evaluation/simulator/trace';
import { totalSimulatorUsage } from '@src/modules/aiOrdering/evaluation/simulator/usage';
import {
  SIMULATOR_NOTES,
  renderAssistantEntry,
  renderCardPress,
  renderCardProblem,
  renderCardRetry,
  renderSimulatorPrompt,
} from '@src/modules/aiOrdering/evaluation/simulator/view';
import { extractText } from '@src/modules/aiOrdering/runtime/model';

import type { BaseMessage } from '@langchain/core/messages';
import type {
  AiOrderingOperation,
  AiOrderingResponse,
  CartDto,
} from '@repo/shared';
import type { ProposalCard } from '@src/modules/aiOrdering/evaluation/simulator/card';
import type {
  SimulatorAssistantRunTrace,
  SimulatorCartLine,
  SimulatorChoiceAnswer,
  SimulatorConversationRecord,
  SimulatorGuestCall,
  SimulatorGuestTurnTrace,
  SimulatorInvalidOutput,
  SimulatorReply,
  SimulatorResolvedChoice,
  SimulatorRunInput,
  SimulatorStopReason,
  SimulatorTurnEvent,
  SimulatorTurnRecord,
} from '@src/modules/aiOrdering/evaluation/simulator/types';
import type {
  SimulatorPending,
  SimulatorTranscriptEntry,
} from '@src/modules/aiOrdering/evaluation/simulator/view';

export const SIMULATOR_DEFAULT_TURN_BUDGET = 30;
const DEFAULT_SIMULATOR_TIMEOUT_MS = 60_000;
const DEFAULT_ASSISTANT_TIMEOUT_MS = 120_000;
/**
 * One retry after an empty reply or a card action the card would not take,
 * then the conversation stops.
 */
const SIMULATOR_ATTEMPTS = 2;

class SimulatorStop extends Error {
  constructor(
    readonly reason: SimulatorStopReason,
    readonly detail?: string,
  ) {
    super(detail ?? reason);
  }
}

type PendingProposal = {
  proposalId: string;
  operations: AiOrderingOperation[];
};
type PendingChoices = {
  promptId: string;
  question: string;
  options: { id: string; label: string }[];
};

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Runs `work` with its own deadline, tied to the caller's abort signal.
 *
 * Races the work against the abort rather than trusting it to honour the
 * signal, so a call that ignores it still cannot hold the conversation open.
 */
async function withDeadline<T>(
  side: 'simulator' | 'assistant',
  timeoutMs: number,
  outer: AbortSignal | undefined,
  work: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  if (outer?.aborted) {
    throw new SimulatorStop('cancelled');
  }

  const controller = new AbortController();
  let timedOut = false;
  let onAbort: () => void = () => undefined;
  const aborted = new Promise<never>((_, reject) => {
    onAbort = () => {
      controller.abort();
      reject(
        timedOut
          ? new SimulatorStop('timeout', `${side} call exceeded ${timeoutMs}ms`)
          : new SimulatorStop('cancelled'),
      );
    };
  });
  const timer = setTimeout(() => {
    timedOut = true;
    onAbort();
  }, timeoutMs);
  outer?.addEventListener('abort', onAbort, { once: true });

  try {
    const pending = work(controller.signal);
    // A call that loses the race may still settle later; its failure is moot.
    pending.catch(() => undefined);

    return await Promise.race([pending, aborted]);
  } catch (error) {
    if (error instanceof SimulatorStop) {
      throw error;
    }

    // Work that rejects on the abort signal can win the race against our own
    // rejection; it is still the deadline or the cancel that ended it.
    if (timedOut) {
      throw new SimulatorStop(
        'timeout',
        `${side} call exceeded ${timeoutMs}ms`,
      );
    }

    if (outer?.aborted) {
      throw new SimulatorStop('cancelled');
    }

    // The runner's own check let this action through, so the refusal is a
    // defect on this side, not a failure of the assistant.
    if (error instanceof SimulatorDecisionRefused) {
      throw new SimulatorStop(
        'error',
        `the assistant refused a card action that passed the check: ${error.message}`,
      );
    }

    // The assistant's own message limit ran out before this run's budget did.
    if (error instanceof SimulatorConversationFull) {
      throw new SimulatorStop('budget_exceeded', error.message);
    }

    throw new SimulatorStop(
      side === 'assistant' ? 'assistant_error' : 'simulator_error',
      errorMessage(error),
    );
  } finally {
    clearTimeout(timer);
    outer?.removeEventListener('abort', onAbort);
  }
}

export async function runSimulatedConversation(
  input: SimulatorRunInput,
): Promise<SimulatorConversationRecord> {
  const { goal, simulatorModel, assistant, options } = input;
  const now = options.now ?? Date.now;
  const startedAt = new Date(now()).toISOString();
  const menu = createSimulatorMenu(options.menu, goal.locale);
  const notesText = SIMULATOR_NOTES[goal.locale];
  const brief = renderSimulatorBrief(goal, menu);
  const goalCart = shownGoalCart(goal, options.menu);
  const cardStyleOf = createCardStyles(options.pickMode ?? 'alternate', goal);
  const budget =
    goal.maxTurns ?? options.turnBudget ?? SIMULATOR_DEFAULT_TURN_BUDGET;
  const simulatorTimeoutMs =
    options.simulatorTimeoutMs ?? DEFAULT_SIMULATOR_TIMEOUT_MS;
  const assistantTimeoutMs =
    options.assistantTimeoutMs ?? DEFAULT_ASSISTANT_TIMEOUT_MS;

  const turns: SimulatorTurnRecord[] = [];
  const invalidOutputs: SimulatorInvalidOutput[] = [];
  const transcript: SimulatorTranscriptEntry[] = [];
  let cart: SimulatorCartLine[] = [];
  let pendingProposal: PendingProposal | null = null;
  let pendingChoices: PendingChoices | null = null;
  /** Names of the products the last reply listed. */
  let listedProducts: string[] | null = null;
  const taskNumber = oneOffTaskNumber(goal);
  /** Every note of the used replies: a later one must not hide a task done. */
  const guestNotes: { turn: number; text: string }[] = [];
  let assistantRuns = 0;
  let stopReason: SimulatorStopReason = 'done';
  let stopDetail: string | undefined;
  let turn: SimulatorTurnRecord | null = null;

  const trace: SimulatorAssistantRunTrace[] | undefined = assistant.takeTrace
    ? []
    : undefined;
  const simulatorTrace: SimulatorGuestTurnTrace[] = [];

  const assistantCall = <T>(work: (signal: AbortSignal) => Promise<T>) =>
    withDeadline('assistant', assistantTimeoutMs, options.signal, work);

  /**
   * An assistant run, with the model calls behind it kept beside the record.
   * Kept when the run fails too: that is the run someone will want to read.
   */
  const assistantRun = async <T>(
    run: SimulatorAssistantRunTrace['run'],
    work: (signal: AbortSignal) => Promise<T>,
  ): Promise<T> => {
    try {
      return await assistantCall(work);
    } finally {
      const calls = assistant.takeTrace?.();

      if (trace && calls) {
        trace.push({ turnNumber: turn?.turnNumber ?? 0, run, calls });
      }
    }
  };

  const takeCart = (next: CartDto) => {
    cart = ownCartLines(next, assistant.participantId);
  };

  const spendRun = () => {
    if (assistantRuns >= budget) {
      throw new SimulatorStop(
        'budget_exceeded',
        `${budget} assistant runs used`,
      );
    }

    assistantRuns += 1;
  };

  /** Accepts the card with what the guest picked on it, as ids. */
  const accept = async (
    events: SimulatorTurnEvent[],
    proposal: PendingProposal,
    resolvedChoices: SimulatorResolvedChoice[],
    messageFollows: boolean,
  ) => {
    spendRun();
    const started = now();
    const result = await assistantRun('decide', (signal) =>
      assistant.decideProposal(
        {
          proposalId: proposal.proposalId,
          decision: 'accept',
          ...(resolvedChoices.length > 0 ? { resolvedChoices } : {}),
        },
        { signal },
      ),
    );
    takeCart(result.cart);
    pendingProposal = null;
    events.push({
      type: 'decision',
      proposalId: proposal.proposalId,
      decision: 'accept',
      ...(resolvedChoices.length > 0 ? { resolvedChoices } : {}),
      ...(result.reply ? { reply: result.reply } : {}),
      ...(messageFollows ? { messageFollows: true } : {}),
      durationMs: now() - started,
    });

    if (result.reply) {
      transcript.push({
        who: 'assistant',
        text: result.reply,
        turn: turn?.turnNumber,
      });
    }
  };

  const send = async (
    events: SimulatorTurnEvent[],
    message: string,
    answer: SimulatorChoiceAnswer | undefined,
  ) => {
    spendRun();
    transcript.push({ who: 'guest', text: message, turn: turn?.turnNumber });
    const started = now();
    const result = await assistantRun('send', (signal) =>
      assistant.send({ message, ...(answer ? { answer } : {}) }, { signal }),
    );
    const response: AiOrderingResponse = result.response;
    takeCart(result.cart);
    events.push({
      type: 'assistant',
      message,
      ...(answer ? { answer } : {}),
      response,
      durationMs: now() - started,
    });
    transcript.push({
      ...renderAssistantEntry(response, menu),
      turn: turn?.turnNumber,
    });
    listedProducts =
      response.type === 'products'
        ? response.productIds.map((id) => menu.productName(id))
        : null;
    pendingProposal =
      response.type === 'proposal' && response.confirmationRequired
        ? { proposalId: response.proposalId, operations: response.operations }
        : null;
    pendingChoices =
      response.type === 'choices'
        ? {
            promptId: response.promptId,
            question: response.question,
            options: response.options.map(({ id, label }) => ({ id, label })),
          }
        : null;
  };

  const currentCard = (): ProposalCard | null =>
    pendingProposal
      ? buildProposalCard(pendingProposal.operations, menu, cart)
      : null;

  const waitingOn = (card: ProposalCard | null): SimulatorPending => ({
    ...(pendingChoices
      ? {
          question: {
            question: pendingChoices.question,
            labels: pendingChoices.options.map((option) => option.label),
          },
        }
      : {}),
    ...(listedProducts ? { products: listedProducts } : {}),
    ...(card ? { card } : {}),
  });

  /** The guest's card action once the card has taken it: ready to press. */
  type CardPress = {
    resolvedChoices: SimulatorResolvedChoice[];
    /** The press as the guest reads it back in the history. */
    line: string;
  };

  const askSimulator = async (
    turnNumber: number,
    card: ProposalCard | null,
  ): Promise<{
    raw: string;
    reply: SimulatorReply;
    press?: CardPress;
    attempts: number;
    durationMs: number;
  }> => {
    const cardStyle =
      card && pendingProposal
        ? cardStyleOf(pendingProposal.proposalId, card)
        : 'either';
    const prompt = renderSimulatorPrompt({
      menu,
      transcript,
      cart,
      pending: { ...waitingOn(card), cardStyle },
      turnNumber,
      ...(goalCart ? { goalDiff: diffGoalCart(goalCart, cart, menu) } : {}),
      ...(taskNumber ? { oneOffTask: { notes: guestNotes } } : {}),
    });
    const messages: BaseMessage[] = [
      new SystemMessage(brief),
      new HumanMessage(prompt),
    ];
    const calls: SimulatorGuestCall[] = [];
    simulatorTrace.push({ turnNumber, calls });
    const started = now();
    let lastCardProblem: string | undefined;

    for (let attempt = 1; attempt <= SIMULATOR_ATTEMPTS; attempt += 1) {
      const sent = messages.map(toTraceMessage);
      let raw: string;
      let usage: SimulatorGuestCall['usage'];

      try {
        const result = await withDeadline(
          'simulator',
          simulatorTimeoutMs,
          options.signal,
          (signal) =>
            simulatorModel.invoke(messages, { signal, seed: goal.seed }),
        );
        raw = extractText(result.content);
        usage = result.usage;
      } catch (error) {
        calls.push({
          callNumber: attempt,
          messages: sent,
          error: errorMessage(error),
        });
        throw error;
      }

      calls.push({
        callNumber: attempt,
        messages: sent,
        output: { role: 'ai', content: raw },
        ...(usage ? { usage } : {}),
      });
      const parsed = parseSimulatorReply(raw);

      if (!parsed.ok) {
        lastCardProblem = undefined;
        invalidOutputs.push({ turnNumber, attempt, raw, error: parsed.error });
        messages.push(
          new AIMessage(raw),
          new HumanMessage(card ? notesText.retryWithCard : notesText.retry),
        );
        continue;
      }

      if (!parsed.reply.card) {
        return {
          raw,
          reply: parsed.reply,
          attempts: attempt,
          durationMs: now() - started,
        };
      }

      // Code plays the card's UI: what the real card would block is not sent,
      // and costs the assistant nothing.
      const check = checkCardAction(card, parsed.reply.card);

      if (check.ok) {
        return {
          raw,
          reply: parsed.reply,
          press: {
            resolvedChoices: check.resolvedChoices,
            // The check refuses any action without a card.
            line: renderCardPress(card!, check.resolvedChoices, menu),
          },
          attempts: attempt,
          durationMs: now() - started,
        };
      }

      // Asked to type the options, a guest may type them and accept at once:
      // the accept is dropped and what it typed is sent.
      if (
        cardStyle === 'talk' &&
        parsed.reply.message &&
        !parsed.reply.leaves &&
        check.problems.every((problem) => problem.kind === 'choice_open')
      ) {
        const { card: _dropped, ...reply } = parsed.reply;

        return { raw, reply, attempts: attempt, durationMs: now() - started };
      }

      const problems = check.problems.map((problem) =>
        renderCardProblem(problem, goal.locale),
      );
      lastCardProblem = problems.join('; ');
      invalidOutputs.push({
        turnNumber,
        attempt,
        raw,
        error: `card action invalid: ${lastCardProblem}`,
      });

      // A guest that is ending is not asked again: the card is left as it is.
      if (parsed.reply.leaves) {
        return {
          raw,
          reply: parsed.reply,
          attempts: attempt,
          durationMs: now() - started,
        };
      }

      messages.push(
        new AIMessage(raw),
        new HumanMessage(
          renderCardRetry(card, check.problems, goal.locale, cardStyle),
        ),
      );
    }

    throw new SimulatorStop(
      'sim_format_error',
      lastCardProblem
        ? `${SIMULATOR_ATTEMPTS} invalid card actions in a row: ${lastCardProblem}`
        : `${SIMULATOR_ATTEMPTS} empty replies in a row`,
    );
  };

  const playTurn = async (record: SimulatorTurnRecord) => {
    const { events, turnNumber } = record;
    const proposal = pendingProposal;

    const { raw, reply, press, attempts, durationMs } = await askSimulator(
      turnNumber,
      currentCard(),
    );
    events.push({ type: 'simulator', raw, reply, attempts, durationMs });
    for (const text of reply.notes ?? []) {
      if (!guestNotes.some((note) => note.text === text)) {
        guestNotes.push({ turn: turnNumber, text });
      }
    }

    if (press && proposal) {
      transcript.push({ who: 'guest', text: press.line, turn: turnNumber });
      await accept(
        events,
        proposal,
        press.resolvedChoices,
        !reply.leaves && Boolean(reply.message),
      );
    }

    // Ending sends nothing: text beside the marker stays in the record only.
    if (reply.leaves) {
      throw new SimulatorStop(reply.givesUp ? 'gave_up' : 'done');
    }

    // Text beside [ACCEPT] goes after the accept, as its own message.
    const { message } = reply;

    if (message) {
      const option = pendingChoices?.options.find(
        (candidate) => candidate.label.trim() === message,
      );
      const answer =
        pendingChoices && option
          ? { promptId: pendingChoices.promptId, optionId: option.id }
          : undefined;

      await send(events, message, answer);
    }
  };

  const finishTurn = (record: SimulatorTurnRecord) => {
    record.cartAfter = cart.map((line) => ({
      ...line,
      optionIds: [...line.optionIds],
    }));
    turns.push(record);
    options.onTurn?.(record);
  };

  try {
    takeCart(await assistantCall((signal) => assistant.getCart({ signal })));

    // A turn may spend no assistant run; this bound ends a conversation the
    // budget alone would not.
    for (let turnNumber = 1; turnNumber <= budget * 3; turnNumber += 1) {
      if (options.signal?.aborted) {
        throw new SimulatorStop('cancelled');
      }

      turn = { turnNumber, events: [], cartAfter: [] };
      await playTurn(turn);
      finishTurn(turn);
      turn = null;
    }

    throw new SimulatorStop(
      'budget_exceeded',
      `${budget * 3} simulator turns used`,
    );
  } catch (error) {
    // An unexpected throw is a defect, but the record so far is the evidence:
    // return it with an `error` stop reason instead of losing it.
    if (error instanceof SimulatorStop) {
      stopReason = error.reason;
      stopDetail = error.detail;
    } else {
      // An abort that throws outside an assistant call is still a cancel.
      stopReason = options.signal?.aborted ? 'cancelled' : 'error';
      stopDetail = errorMessage(error);
    }

    if (turn && turn.events.length > 0) {
      finishTurn(turn);
    }
  }

  return {
    goal,
    seed: goal.seed,
    models: options.models ?? {},
    brief,
    startedAt,
    finishedAt: new Date(now()).toISOString(),
    turns,
    invalidOutputs,
    assistantRuns,
    stopReason,
    ...(stopDetail ? { stopDetail } : {}),
    finalOwnCart: cart,
    usage: {
      simulator: totalSimulatorUsage(
        simulatorTrace.flatMap((entry) => entry.calls),
      ),
      ...(trace
        ? {
            assistant: totalSimulatorUsage(
              trace.flatMap((entry) => entry.calls),
            ),
          }
        : {}),
    },
    ...(trace ? { trace } : {}),
    simulatorTrace,
  };
}
