/**
 * The user simulator's contracts: what a goal says, what the assistant port can
 * do, and what one simulated conversation leaves behind.
 *
 * The record is shaped like the document a stored evaluation run will hold, so
 * persisting it later is a write, not a translation.
 */

import type {
  AiOrderingEvalPickMode,
  AiOrderingResponse,
  CartDto,
  PublicMenuDto,
  SupportedLocale,
} from '@repo/shared';
import type { AiOrderingTextModel } from '@src/modules/aiOrdering/runtime/model';
import type { AiOrderingTokenUsage } from '@src/modules/aiOrdering/runtime/tokenUsage';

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
  /** The rule a one-off task step comes from, for reporting. */
  ruleName?: string;
  /**
   * The guest's own cart once this step is done, counting every step before it.
   * For grading the final cart, and for some goals the turn prompt says how
   * the guest's cart differs from it (goalDiff.ts). Code does not use it to
   * decide proposals: the guest does.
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
  /** The names of the goal's rules, for reporting; older runs hold ids. */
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

/** One message of a model call, as plain JSON. */
export type SimulatorTraceMessage = {
  /** `system`, `human`, `ai` or `tool`. */
  role: string;
  content: string;
  toolCalls?: { name: string; args: unknown }[];
  /** On a `tool` message: the call it answers. */
  toolCallId?: string;
};

/** One call the assistant made to its model. */
export type SimulatorModelCall = {
  /** 1-based within the assistant run, so a repair reads as call 2. */
  callNumber: number;
  /** The tools the model was offered. */
  toolNames: string[];
  /** Everything the model was sent, system prompt included. */
  messages: SimulatorTraceMessage[];
  output?: SimulatorTraceMessage;
  /** The provider error, when the call failed. */
  error?: string;
  /** Absent when the call reported none, a failed one included. */
  usage?: AiOrderingTokenUsage;
};

/** One side's tokens over a conversation. */
export type SimulatorUsageTotals = {
  calls: number;
  /** Calls not in the token counts, because they reported no usage. */
  callsWithoutUsage: number;
  inputTokens: number;
  outputTokens: number;
};

export type SimulatorUsage = {
  simulator: SimulatorUsageTotals;
  /** Absent when the port records no model calls. */
  assistant?: SimulatorUsageTotals;
};

/**
 * What was done with a proposal card. The simulated guest only accepts;
 * `reject` stays for stored records and the assistant port.
 */
export type SimulatorDecision = 'accept' | 'reject';

/** An answer to one choice on a proposal card, by id: what the service takes. */
export type SimulatorResolvedChoice = {
  operationId: string;
  modifierId: string;
  optionIds: string[];
};

/**
 * One call the simulated guest's model made, shaped like an assistant call.
 * A retry after an invalid reply is the next call, whose messages hold the
 * first exchange.
 */
export type SimulatorGuestCall = {
  /** 1-based within the turn. */
  callNumber: number;
  /** Everything the model was sent: the brief, the turn's prompt, any retry. */
  messages: SimulatorTraceMessage[];
  output?: SimulatorTraceMessage;
  /** The provider error, when the call failed. */
  error?: string;
  /** Absent when the call reported none, a failed one included. */
  usage?: AiOrderingTokenUsage;
};

/** The guest model's calls in one turn. Super admin only, like the assistant's. */
export type SimulatorGuestTurnTrace = {
  turnNumber: number;
  calls: SimulatorGuestCall[];
};

/**
 * The model calls behind one assistant run.
 *
 * Holds prompts and tool calls: for super admin debugging only. It is its own
 * field on the record so a merchant-facing view can drop it whole.
 */
export type SimulatorAssistantRunTrace = {
  turnNumber: number;
  /** The run's event in that turn: a message sent, or a proposal decided. */
  run: 'send' | 'decide';
  calls: SimulatorModelCall[];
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
    input: {
      proposalId: string;
      decision: SimulatorDecision;
      /** Answers to choices on the card; meaningful on accept only. */
      resolvedChoices?: SimulatorResolvedChoice[];
    },
    options: SimulatorPortCallOptions,
  ): Promise<SimulatorDecideResult>;
  /**
   * The model calls made since the last take. Present only on a port that
   * drives a real assistant; the record then carries a `trace`.
   */
  takeTrace?(): SimulatorModelCall[];
};

/** One `[PICK item > choice > option]` line, by the names the guest read. */
export type SimulatorCardPick = {
  item: string;
  choice: string;
  option: string;
};

/**
 * The card markers a reply held, as written. Judged against the waiting card
 * by code (card.ts), not here.
 */
export type SimulatorCardAction = {
  /** One `accept` per `[ACCEPT]` found. Older records may hold `reject`. */
  decisions: SimulatorDecision[];
  picks: SimulatorCardPick[];
  /** `[PICK ...]` lines that did not have item, choice and option parts. */
  malformedPicks: string[];
};

/** One reply of the simulated guest, read from its plain text. */
export type SimulatorReply = {
  /**
   * What the guest typed to the assistant; empty when it only ends or only
   * accepts. Text beside [ACCEPT] is sent after the accept; beside an ending
   * marker it is kept here but not sent.
   */
  message: string;
  /** The guest wrote an ending marker: [SUBMIT], [END] or [GIVEUP]. */
  leaves: boolean;
  /**
   * Which one, when `leaves`: true for [SUBMIT]. Stored records from before
   * [SUBMIT] lack it.
   */
  submits?: boolean;
  /** The ending was [GIVEUP]. */
  givesUp?: true;
  /** Present when the reply held a card marker. */
  card?: SimulatorCardAction;
  /** The `[NOTE]` lines, the guest's notes to itself. Never sent. */
  notes?: string[];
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
      /** The model's text as written, marker included. */
      raw: string;
      reply: SimulatorReply;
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
      /** What the guest chose on the card. */
      decision: SimulatorDecision;
      /** The choices the guest answered on the card, by id. */
      resolvedChoices?: SimulatorResolvedChoice[];
      reply?: string;
      /**
       * Text written beside the accept was to be sent after it. Stored records
       * without it never sent that text.
       */
      messageFollows?: boolean;
      durationMs: number;
    }
  | {
      /** No longer recorded; kept so stored conversations still read. */
      type: 'guard';
      kind: 'end_after_answer';
      detail: string;
    };

export type SimulatorTurnRecord = {
  turnNumber: number;
  events: SimulatorTurnEvent[];
  cartAfter: SimulatorCartLine[];
};

export type SimulatorInvalidOutput = {
  turnNumber: number;
  attempt: number;
  raw: string;
  error: string;
};

export type SimulatorStopReason =
  /** The guest ended the conversation: submitted the order, or left. */
  | 'done'
  /** The guest gave up: the assistant kept failing at the same thing. */
  | 'gave_up'
  | 'budget_exceeded'
  /** No longer used to stop a run; kept so stored conversations still read. */
  | 'stalled'
  | 'sim_format_error'
  /** The simulator's provider call itself failed. */
  | 'simulator_error'
  | 'assistant_error'
  | 'timeout'
  | 'cancelled'
  /** The runner itself threw: what was recorded up to then is kept. */
  | 'error';

export type SimulatorConversationRecord = {
  goal: SimulatorGoal;
  seed: number;
  models: { simulator?: string; assistant?: string };
  /** The rendered simulator brief, so a run can be read without the code. */
  brief: string;
  startedAt: string;
  finishedAt: string;
  turns: SimulatorTurnRecord[];
  invalidOutputs: SimulatorInvalidOutput[];
  assistantRuns: number;
  stopReason: SimulatorStopReason;
  stopDetail?: string;
  finalOwnCart: SimulatorCartLine[];
  /** Tokens per side; money is worked out from these when they are read. */
  usage: SimulatorUsage;
  /** Present when the port records model calls. Super admin only. */
  trace?: SimulatorAssistantRunTrace[];
  /**
   * The simulated guest's own model calls, per turn: always recorded. Every
   * call opens with `brief` as its system message, so a stored copy points at
   * the brief instead of repeating it. Super admin only.
   */
  simulatorTrace: SimulatorGuestTurnTrace[];
};

export type SimulatorRunOptions = {
  menu: PublicMenuDto;
  /** Assistant runs allowed when the goal names none. Default 30. */
  turnBudget?: number;
  /** How the guest is told to choose card options. Default `alternate`. */
  pickMode?: AiOrderingEvalPickMode;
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
