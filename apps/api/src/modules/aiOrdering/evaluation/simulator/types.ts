/**
 * The user simulator's contracts: what a goal says, what the assistant port can
 * do, and what one simulated conversation leaves behind.
 *
 * The record is shaped like the document a stored evaluation run will hold, so
 * persisting it later is a write, not a translation.
 */

import type {
  AiOrderingResponse,
  CartDto,
  PublicMenuDto,
  SupportedLocale,
} from '@repo/shared';
import type { AiOrderingTextModel } from '@src/modules/aiOrdering/runtime/model';

/** One cart line as the guest's own cart should hold it. */
export type SimulatorExpectedLine = {
  productId: string;
  quantity: number;
  /** Omitted or empty means the product's defaults. */
  optionIds?: string[];
};

export type SimulatorStepKind = 'order' | 'landmine' | 'question' | 'end';

export type SimulatorGoalStep = {
  /** What the guest does at this step, in the goal's language. */
  text: string;
  kind: SimulatorStepKind;
  /**
   * The guest's own cart once this step is done, counting every step before it.
   * Never shown to the simulator.
   */
  expectedCart?: SimulatorExpectedLine[];
};

/**
 * What the guest picks when the assistant asks about an option the steps did
 * not mention. Rendered to the simulator by name.
 */
export type SimulatorGoalAnswer = {
  productId: string;
  modifierId: string;
  optionIds: string[];
};

export type SimulatorKnobs = {
  /** Say everything in the first message, or one item per message. */
  delivery: 'all_at_once' | 'one_by_one';
  /** Full menu names, or the short names people actually say. */
  naming: 'exact' | 'casual';
  tone: 'polite' | 'brief' | 'chatty';
  /** Say every option up front, or only when the assistant asks. */
  options: 'say_all' | 'wait_to_be_asked';
};

export type SimulatorEndType = 'complete' | 'abandon' | 'question' | 'sold_out';

export type SimulatorGoal = {
  id: string;
  source: 'pinned' | 'sampled';
  seed: number;
  locale: SupportedLocale;
  /** Rule ids the goal was drawn from, for reporting only. */
  rules: string[];
  knobs: SimulatorKnobs;
  endType: SimulatorEndType;
  steps: SimulatorGoalStep[];
  answers?: SimulatorGoalAnswer[];
  /** Assistant runs allowed. Falls back to the run options, then 30. */
  maxTurns?: number;
};

/** A choices button the guest pressed. */
export type SimulatorChoiceAnswer = { promptId: string; optionId: string };

export type SimulatorPortCallOptions = { signal: AbortSignal };

export type SimulatorSendResult = {
  response: AiOrderingResponse;
  cart: CartDto;
};

export type SimulatorDecideResult = {
  /** The assistant's closing line, when it says one. */
  reply?: string;
  cart: CartDto;
};

/**
 * Everything a guest can do in the ordering panel, and nothing more.
 *
 * Sending a message while a proposal still waits for a decision settles that
 * proposal as superseded, as the service does; the port owns that.
 */
export type SimulatorAssistantPort = {
  /** The guest the simulator plays. Their lines are "own" in the cart. */
  participantId: string;
  getCart(options: SimulatorPortCallOptions): Promise<CartDto>;
  send(
    input: { message: string; answer?: SimulatorChoiceAnswer },
    options: SimulatorPortCallOptions,
  ): Promise<SimulatorSendResult>;
  decideProposal(
    input: { proposalId: string; decision: 'accept' | 'reject' },
    options: SimulatorPortCallOptions,
  ): Promise<SimulatorDecideResult>;
};

export type SimulatorRequestedAction =
  | 'add'
  | 'update'
  | 'remove'
  | 'ask'
  | 'other';

/** One thing the simulated guest says it asked for in its message. */
export type SimulatorRequested = {
  action: SimulatorRequestedAction;
  product?: string | undefined;
  quantity?: number | undefined;
  options?: string[] | undefined;
};

export type SimulatorStatus = 'continue' | 'done' | 'give_up';

export type SimulatorOutput = {
  message: string;
  requested: SimulatorRequested[];
  /** 1-based index into the goal's steps. */
  currentStep: number;
  proposalDecision?: 'accept' | 'reject' | 'ignore' | undefined;
  selectedOption?: string | undefined;
  status: SimulatorStatus;
  reason: string;
};

/** A requested entry with the ids code mapped its names to. */
export type SimulatorMappedRequested = SimulatorRequested & {
  productId?: string;
  optionIds?: string[];
};

/** A cart line the guest owns, as the record stores it. */
export type SimulatorCartLine = {
  itemId: string;
  productId: string;
  quantity: number;
  optionIds: string[];
};

export type SimulatorTurnEvent =
  | {
      type: 'simulator';
      output: SimulatorOutput;
      requested: SimulatorMappedRequested[];
      attempts: number;
      durationMs: number;
    }
  | {
      type: 'assistant';
      message: string;
      answer?: SimulatorChoiceAnswer;
      response: AiOrderingResponse;
      durationMs: number;
    }
  | {
      type: 'decision';
      proposalId: string;
      decision: 'accept' | 'reject' | 'ignore';
      decidedBy: 'code' | 'simulator';
      /** Why code decided as it did. */
      reason?: string;
      reply?: string;
      durationMs: number;
    }
  | {
      type: 'guard';
      kind: 'pending_proposal_blocks_end' | 'end_after_answer';
      detail: string;
    };

export type SimulatorTurnRecord = {
  turnNumber: number;
  events: SimulatorTurnEvent[];
  cartAfter: SimulatorCartLine[];
};

export type SimulatorDriftKind =
  | 'unmapped_product'
  | 'unmapped_option'
  | 'unoffered_choice';

export type SimulatorDriftEvent = {
  turnNumber: number;
  kind: SimulatorDriftKind;
  value: string;
  detail?: string;
};

export type SimulatorInvalidOutput = {
  turnNumber: number;
  attempt: number;
  raw: string;
  error: string;
};

export type SimulatorStopReason =
  | 'done'
  | 'give_up'
  | 'budget_exceeded'
  | 'stalled'
  | 'sim_format_error'
  /** The simulator's provider call itself failed. */
  | 'simulator_error'
  | 'assistant_error'
  | 'timeout'
  | 'cancelled';

export type SimulatorConversationRecord = {
  goal: SimulatorGoal;
  seed: number;
  models: { simulator?: string; assistant?: string };
  /** The rendered simulator brief, so a run can be read without the code. */
  brief: string;
  startedAt: string;
  finishedAt: string;
  turns: SimulatorTurnRecord[];
  driftEvents: SimulatorDriftEvent[];
  invalidOutputs: SimulatorInvalidOutput[];
  assistantRuns: number;
  stopReason: SimulatorStopReason;
  stopDetail?: string;
  finalOwnCart: SimulatorCartLine[];
};

export type SimulatorRunOptions = {
  menu: PublicMenuDto;
  /** Assistant runs allowed when the goal names none. Default 30. */
  turnBudget?: number;
  /** Consecutive simulator turns with no cart change and no new request. Default 4. */
  stallTurns?: number;
  /** Per simulator call. Default 60s. */
  simulatorTimeoutMs?: number;
  /** Per assistant call. Default 120s. */
  assistantTimeoutMs?: number;
  /** Recorded as-is; the runner does not read them. */
  models?: { simulator?: string; assistant?: string };
  signal?: AbortSignal;
  onTurn?: (turn: SimulatorTurnRecord) => void;
  now?: () => number;
};

export type SimulatorRunInput = {
  goal: SimulatorGoal;
  simulatorModel: AiOrderingTextModel;
  assistant: SimulatorAssistantPort;
  options: SimulatorRunOptions;
};
