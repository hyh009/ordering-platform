/**
 * One simulated conversation: an LLM guest working through a goal against the
 * assistant, until it ends, gives up, or code stops it.
 *
 * The guest model only plays the guest: it types plain text, and writes the
 * leave marker when it is done. Everything else is code's: proposals are
 * accepted or rejected against the goal's expected carts, a reply matching an
 * option button presses it, and leaving waits until the guest has read the
 * assistant's answer. A rule left to the prompt is a rule a model at
 * temperature 0 breaks the same way every run.
 */

import {
  AIMessage,
  HumanMessage,
  SystemMessage,
} from '@langchain/core/messages';
import { renderSimulatorBrief } from '@src/modules/aiOrdering/evaluation/simulator/brief';
import {
  applyOperations,
  checkAgainstExpected,
  ownCartLines,
} from '@src/modules/aiOrdering/evaluation/simulator/expectedCart';
import { createSimulatorMenu } from '@src/modules/aiOrdering/evaluation/simulator/menu';
import { parseSimulatorReply } from '@src/modules/aiOrdering/evaluation/simulator/output';
import {
  SIMULATOR_NOTES,
  renderAssistantResponse,
  renderSimulatorPrompt,
} from '@src/modules/aiOrdering/evaluation/simulator/view';
import { extractText } from '@src/modules/aiOrdering/runtime/model';

import type { BaseMessage } from '@langchain/core/messages';
import type {
  AiOrderingOperation,
  AiOrderingResponse,
  CartDto,
} from '@repo/shared';
import type {
  SimulatorAssistantRunTrace,
  SimulatorCartLine,
  SimulatorChoiceAnswer,
  SimulatorConversationRecord,
  SimulatorExpectedLine,
  SimulatorInvalidOutput,
  SimulatorReply,
  SimulatorRunInput,
  SimulatorStopReason,
  SimulatorTurnEvent,
  SimulatorTurnRecord,
} from '@src/modules/aiOrdering/evaluation/simulator/types';
import type {
  SimulatorScreen,
  SimulatorTranscriptEntry,
} from '@src/modules/aiOrdering/evaluation/simulator/view';

export const SIMULATOR_DEFAULT_TURN_BUDGET = 30;
const DEFAULT_STALL_TURNS = 6;
const DEFAULT_SIMULATOR_TIMEOUT_MS = 60_000;
const DEFAULT_ASSISTANT_TIMEOUT_MS = 120_000;
/** One retry after an empty reply, then the conversation stops. */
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

    throw new SimulatorStop(
      side === 'assistant' ? 'assistant_error' : 'simulator_error',
      errorMessage(error),
    );
  } finally {
    clearTimeout(timer);
    outer?.removeEventListener('abort', onAbort);
  }
}

function cartKey(lines: SimulatorCartLine[]): string {
  return JSON.stringify(
    lines
      .map((line) => [line.productId, line.quantity, line.optionIds.join(',')])
      .sort(),
  );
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
  const budget =
    goal.maxTurns ?? options.turnBudget ?? SIMULATOR_DEFAULT_TURN_BUDGET;
  const stallTurns = options.stallTurns ?? DEFAULT_STALL_TURNS;
  const simulatorTimeoutMs =
    options.simulatorTimeoutMs ?? DEFAULT_SIMULATOR_TIMEOUT_MS;
  const assistantTimeoutMs =
    options.assistantTimeoutMs ?? DEFAULT_ASSISTANT_TIMEOUT_MS;

  const turns: SimulatorTurnRecord[] = [];
  const invalidOutputs: SimulatorInvalidOutput[] = [];
  const transcript: SimulatorTranscriptEntry[] = [];
  let notes: string[] = [];
  let cart: SimulatorCartLine[] = [];
  let pendingProposal: PendingProposal | null = null;
  let pendingChoices: PendingChoices | null = null;
  let assistantRuns = 0;
  let stallCount = 0;
  let stopReason: SimulatorStopReason = 'done';
  let stopDetail: string | undefined;
  let turn: SimulatorTurnRecord | null = null;

  const trace: SimulatorAssistantRunTrace[] | undefined = assistant.takeTrace
    ? []
    : undefined;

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

  // A goal with no expected cart wants the guest's cart left as it is.
  const expectedCarts: SimulatorExpectedLine[][] = goal.steps.flatMap((step) =>
    step.expectedCart ? [step.expectedCart] : [],
  );

  if (expectedCarts.length === 0) {
    expectedCarts.push([]);
  }

  /**
   * Accept when the cart after the proposal fits any step's expected cart:
   * the guest may say several steps at once, so code does not track which step
   * it is on. Rejects with the first step's reason.
   */
  const judge = (proposal: PendingProposal) => {
    const after = applyOperations(cart, proposal.operations);
    const checks = expectedCarts.map((expected) =>
      checkAgainstExpected(menu, after, expected),
    );

    return checks.find((check) => check.consistent) ?? checks[0]!;
  };

  const decide = async (
    events: SimulatorTurnEvent[],
    proposal: PendingProposal,
    decision: 'accept' | 'reject',
    reason?: string,
  ) => {
    spendRun();
    const started = now();
    const result = await assistantRun('decide', (signal) =>
      assistant.decideProposal(
        { proposalId: proposal.proposalId, decision },
        { signal },
      ),
    );
    takeCart(result.cart);
    pendingProposal = null;
    events.push({
      type: 'decision',
      proposalId: proposal.proposalId,
      decision,
      ...(reason ? { reason } : {}),
      ...(result.reply ? { reply: result.reply } : {}),
      durationMs: now() - started,
    });

    if (result.reply) {
      transcript.push({ who: 'assistant', text: result.reply });
    }
  };

  const send = async (
    events: SimulatorTurnEvent[],
    message: string,
    answer: SimulatorChoiceAnswer | undefined,
  ) => {
    spendRun();
    transcript.push({ who: 'guest', text: message });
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
      who: 'assistant',
      text: renderAssistantResponse(response, menu),
    });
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

  const screen = (): SimulatorScreen => ({
    ...(pendingChoices
      ? {
          choices: {
            question: pendingChoices.question,
            labels: pendingChoices.options.map((option) => option.label),
          },
        }
      : {}),
  });

  const askSimulator = async (
    turnNumber: number,
  ): Promise<{
    raw: string;
    reply: SimulatorReply;
    attempts: number;
    durationMs: number;
  }> => {
    const prompt = renderSimulatorPrompt({
      menu,
      transcript,
      cart,
      screen: screen(),
      notes,
    });
    const messages: BaseMessage[] = [
      new SystemMessage(brief),
      new HumanMessage(prompt),
    ];
    const started = now();

    for (let attempt = 1; attempt <= SIMULATOR_ATTEMPTS; attempt += 1) {
      const result = await withDeadline(
        'simulator',
        simulatorTimeoutMs,
        options.signal,
        (signal) => simulatorModel.invoke(messages, { signal }),
      );
      const raw = extractText(result.content);
      const parsed = parseSimulatorReply(raw);

      if (parsed.ok) {
        return {
          raw,
          reply: parsed.reply,
          attempts: attempt,
          durationMs: now() - started,
        };
      }

      invalidOutputs.push({ turnNumber, attempt, raw, error: parsed.error });
      messages.push(new AIMessage(raw), new HumanMessage(notesText.retry));
    }

    throw new SimulatorStop(
      'sim_format_error',
      `${SIMULATOR_ATTEMPTS} empty replies in a row`,
    );
  };

  const playTurn = async (record: SimulatorTurnRecord) => {
    const { events, turnNumber } = record;
    const cartBefore = cartKey(cart);

    // Code presses the proposal's buttons before the guest speaks.
    if (pendingProposal) {
      const check = judge(pendingProposal);

      if (check.consistent) {
        await decide(events, pendingProposal, 'accept');
        notes.push(notesText.pressedAccept);
      } else {
        await decide(events, pendingProposal, 'reject', check.reason);
        notes.push(notesText.pressedReject(check.reason));
      }
    }

    const { raw, reply, attempts, durationMs } = await askSimulator(turnNumber);
    notes = [];
    events.push({ type: 'simulator', raw, reply, attempts, durationMs });

    if (reply.message) {
      const option = pendingChoices?.options.find(
        (candidate) => candidate.label.trim() === reply.message,
      );
      const answer =
        pendingChoices && option
          ? { promptId: pendingChoices.promptId, optionId: option.id }
          : undefined;

      await send(events, reply.message, answer);

      // The guest has not read this answer yet: it may be "sold out" or a new
      // question. Leaving counts only once the guest has read it and still goes.
      if (reply.leaves) {
        events.push({
          type: 'guard',
          kind: 'end_after_answer',
          detail: 'leaving deferred until the guest has read the answer',
        });
        notes.push(notesText.endAfterAnswer);
      }
    } else if (reply.leaves) {
      throw new SimulatorStop('done');
    }

    stallCount = cartKey(cart) === cartBefore ? stallCount + 1 : 0;

    if (stallCount >= stallTurns) {
      throw new SimulatorStop(
        'stalled',
        `${stallTurns} turns without a change to the guest's cart`,
      );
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
    ...(trace ? { trace } : {}),
  };
}
