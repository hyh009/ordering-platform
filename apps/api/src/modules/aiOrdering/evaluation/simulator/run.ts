/**
 * One simulated conversation: an LLM guest working through a goal against the
 * assistant, until it ends, gives up, or code stops it.
 *
 * The guest model only writes what the guest types and what it presses. Every
 * rule that decides whether the conversation is sound lives here, in code: a
 * proposal still on screen blocks the end, `done` waits for the assistant's
 * answer, a proposal is judged against the expected cart when the goal has one.
 * A rule left to the prompt is a rule a model at temperature 0 breaks the same
 * way every run.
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
import { parseSimulatorOutput } from '@src/modules/aiOrdering/evaluation/simulator/output';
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
import type { SimulatorMenu } from '@src/modules/aiOrdering/evaluation/simulator/menu';
import type {
  SimulatorCartLine,
  SimulatorChoiceAnswer,
  SimulatorConversationRecord,
  SimulatorDriftEvent,
  SimulatorExpectedLine,
  SimulatorInvalidOutput,
  SimulatorMappedRequested,
  SimulatorOutput,
  SimulatorRequested,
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
const DEFAULT_STALL_TURNS = 4;
const DEFAULT_SIMULATOR_TIMEOUT_MS = 60_000;
const DEFAULT_ASSISTANT_TIMEOUT_MS = 120_000;
/** One retry with the validation error, then the conversation stops. */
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

function mapRequested(
  requested: SimulatorRequested[],
  menu: SimulatorMenu,
  turnNumber: number,
  drift: SimulatorDriftEvent[],
): SimulatorMappedRequested[] {
  return requested.map((entry) => {
    if (!entry.product) {
      return { ...entry };
    }

    const productId = menu.findProductId(entry.product);

    if (!productId) {
      drift.push({
        turnNumber,
        kind: 'unmapped_product',
        value: entry.product,
      });

      return { ...entry };
    }

    const optionIds: string[] = [];

    for (const option of entry.options ?? []) {
      const optionId = menu.findOptionId(productId, option);

      if (optionId) {
        optionIds.push(optionId);
      } else {
        drift.push({
          turnNumber,
          kind: 'unmapped_option',
          value: option,
          detail: entry.product,
        });
      }
    }

    return { ...entry, productId, optionIds };
  });
}

function cartKey(lines: SimulatorCartLine[]): string {
  return JSON.stringify(
    lines
      .map((line) => [line.productId, line.quantity, line.optionIds.join(',')])
      .sort(),
  );
}

function requestedKey(requested: SimulatorMappedRequested[]): string {
  return JSON.stringify(
    requested.map((entry) => [
      entry.action,
      entry.productId ?? entry.product ?? '',
      entry.quantity ?? null,
      [...(entry.optionIds ?? entry.options ?? [])].sort(),
    ]),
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
  const driftEvents: SimulatorDriftEvent[] = [];
  const invalidOutputs: SimulatorInvalidOutput[] = [];
  const transcript: SimulatorTranscriptEntry[] = [];
  let notes: string[] = [];
  let cart: SimulatorCartLine[] = [];
  let pendingProposal: PendingProposal | null = null;
  let pendingChoices: PendingChoices | null = null;
  let currentStep = 1;
  let assistantRuns = 0;
  let stallCount = 0;
  let lastRequested = requestedKey([]);
  let stopReason: SimulatorStopReason = 'done';
  let stopDetail: string | undefined;
  let turn: SimulatorTurnRecord | null = null;

  const assistantCall = <T>(work: (signal: AbortSignal) => Promise<T>) =>
    withDeadline('assistant', assistantTimeoutMs, options.signal, work);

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

  const expectedFor = (step: number): SimulatorExpectedLine[] | undefined =>
    goal.steps[Math.min(step, goal.steps.length) - 1]?.expectedCart;

  const decide = async (
    events: SimulatorTurnEvent[],
    proposal: PendingProposal,
    decision: 'accept' | 'reject',
    decidedBy: 'code' | 'simulator',
    reason?: string,
  ) => {
    spendRun();
    const started = now();
    const result = await assistantCall((signal) =>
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
      decidedBy,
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
    const result = await assistantCall((signal) =>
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
    ...(pendingProposal
      ? {
          proposal: {
            summaries: pendingProposal.operations.map(
              (operation) => operation.summary,
            ),
          },
        }
      : {}),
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
    output: SimulatorOutput;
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
      const parsed = parseSimulatorOutput(raw);

      if (parsed.ok) {
        return {
          output: parsed.output,
          attempts: attempt,
          durationMs: now() - started,
        };
      }

      invalidOutputs.push({ turnNumber, attempt, raw, error: parsed.error });
      // The model sees what it wrote next to what was wrong with it.
      messages.push(
        new AIMessage(raw),
        new HumanMessage(notesText.retry(parsed.error)),
      );
    }

    throw new SimulatorStop(
      'sim_format_error',
      `${SIMULATOR_ATTEMPTS} malformed replies in a row`,
    );
  };

  const playTurn = async (record: SimulatorTurnRecord) => {
    const { events, turnNumber } = record;
    const cartBefore = cartKey(cart);

    // A proposal the goal can judge is decided by code, before the guest speaks.
    const expected = pendingProposal ? expectedFor(currentStep) : undefined;

    if (pendingProposal && expected) {
      const check = checkAgainstExpected(
        menu,
        applyOperations(cart, pendingProposal.operations),
        expected,
      );

      if (check.consistent) {
        await decide(events, pendingProposal, 'accept', 'code');
        notes.push(notesText.codeAccepted);
      } else {
        await decide(events, pendingProposal, 'reject', 'code', check.reason);
        notes.push(notesText.codeRejected(check.reason));
      }
    }

    const { output, attempts, durationMs } = await askSimulator(turnNumber);
    notes = [];
    const requested = mapRequested(
      output.requested,
      menu,
      turnNumber,
      driftEvents,
    );
    events.push({ type: 'simulator', output, requested, attempts, durationMs });
    currentStep = Math.max(1, Math.min(output.currentStep, goal.steps.length));

    const ending = output.status !== 'continue';

    if (pendingProposal) {
      const decision = output.proposalDecision;

      if (decision === 'accept' || decision === 'reject') {
        await decide(events, pendingProposal, decision, 'simulator');

        if (decision === 'reject' && !output.message) {
          notes.push(notesText.rejected);
        }
      } else if (output.message) {
        // Typing over the proposal: the port settles it as superseded.
        events.push({
          type: 'decision',
          proposalId: pendingProposal.proposalId,
          decision: 'ignore',
          decidedBy: 'simulator',
          durationMs: 0,
        });
      } else if (!ending) {
        notes.push(notesText.decisionRequired);
      }
    }

    let message = output.message;
    let answer: SimulatorChoiceAnswer | undefined;

    if (output.selectedOption) {
      const option = pendingChoices?.options.find(
        (candidate) => candidate.label.trim() === output.selectedOption?.trim(),
      );

      if (pendingChoices && option) {
        answer = { promptId: pendingChoices.promptId, optionId: option.id };
        message = message || option.label;
      } else {
        driftEvents.push({
          turnNumber,
          kind: 'unoffered_choice',
          value: output.selectedOption,
          ...(pendingChoices
            ? { detail: pendingChoices.options.map((o) => o.label).join(' | ') }
            : {}),
        });
        message = message || output.selectedOption;
      }
    }

    if (message) {
      await send(events, message, answer);

      // The guest has not seen this answer yet: it may be "sold out" or a new
      // question. The end counts only once the guest has read it and still ends.
      if (ending) {
        events.push({
          type: 'guard',
          kind: 'end_after_answer',
          detail: `${output.status} deferred until the guest has seen the answer`,
        });
        notes.push(notesText.endAfterAnswer);
      }
    } else if (ending) {
      if (pendingProposal) {
        events.push({
          type: 'guard',
          kind: 'pending_proposal_blocks_end',
          detail: `${output.status} refused: proposal ${pendingProposal.proposalId} undecided`,
        });
        notes.push(notesText.pendingBlocksEnd);
      } else {
        throw new SimulatorStop(
          output.status === 'done' ? 'done' : 'give_up',
          output.reason,
        );
      }
    }

    const key = requestedKey(requested);
    const newRequest = requested.length > 0 && key !== lastRequested;
    lastRequested = requested.length > 0 ? key : lastRequested;
    stallCount =
      cartKey(cart) === cartBefore && !newRequest ? stallCount + 1 : 0;

    if (stallCount >= stallTurns) {
      throw new SimulatorStop(
        'stalled',
        `${stallTurns} turns without a cart change or a new request`,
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

    // Guard turns spend no assistant run, so the budget alone cannot end a
    // guest that keeps refusing to decide; this bound can.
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
    if (!(error instanceof SimulatorStop)) {
      throw error;
    }

    stopReason = error.reason;
    stopDetail = error.detail;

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
    driftEvents,
    invalidOutputs,
    assistantRuns,
    stopReason,
    ...(stopDetail ? { stopDetail } : {}),
    finalOwnCart: cart,
  };
}
