import { z } from 'zod';

import { supportedLocales } from './metadata.js';

import type {
  AiOrderingPromptPreludeDto,
  AiOrderingResponse,
} from './aiOrdering.js';
import type { ApiSuccessResponse } from './api.js';
import type { LocalizedStringDto, SupportedLocale } from './metadata.js';
import type { PublicMenuDto } from './publicMenu.js';

// ── AI ordering evaluation ──────────────────────────────────────────────────
// Batches of simulated guests run against a real store's menu, started and
// read by platform super admins. The records hold prompts and tool calls: they
// are the platform's debugging material, not a merchant's.

const evalIdSchema = z.string().trim().min(1).max(120);
const evalTextSchema = z.string().trim().min(1).max(2000);

export const aiOrderingEvalStepKinds = [
  'order',
  'landmine',
  'question',
  'end',
] as const;

export const aiOrderingEvalEndTypes = [
  'complete',
  'abandon',
  'question',
  'sold_out',
] as const;

/** How a guest says things; the values each style can take. */
export const aiOrderingEvalStyles = {
  delivery: ['all_at_once', 'one_by_one'],
  naming: ['exact', 'casual'],
  tone: ['polite', 'brief', 'chatty'],
  options: ['say_all', 'wait_to_be_asked'],
} as const;

export type AiOrderingEvalStyle = keyof typeof aiOrderingEvalStyles;

/**
 * A rule's or group's name. A goal keeps the names of its rules, so a name
 * must fit a goal's `rules` entry.
 */
export const aiOrderingEvalNameSchema = z.string().trim().min(1).max(120);

/**
 * A rule or group id as it is stored. A Mongo id is the same id in any casing,
 * so it is lower-cased before it is compared or saved.
 */
export const aiOrderingEvalStoredId = (id: string) =>
  /^[0-9a-f]{24}$/i.test(id) ? id.toLowerCase() : id;

export const aiOrderingEvalRefIdSchema = evalIdSchema.transform(
  aiOrderingEvalStoredId,
);

const expectedLineSchema = z.object({
  productId: evalIdSchema,
  quantity: z.number().int().min(1).max(99),
  optionIds: z.array(evalIdSchema).max(30).optional(),
});

/**
 * One goal a simulated guest works through, as the goal generator draws it or
 * as written by hand.
 */
export const aiOrderingEvalGoalSchema = z.object({
  id: evalIdSchema,
  source: z.enum(['pinned', 'sampled']),
  seed: z.number().int(),
  locale: z.enum(supportedLocales),
  /** The names of the goal's rules; runs stored earlier hold rule ids. */
  rules: z.array(aiOrderingEvalNameSchema).max(50),
  knobs: z.object({
    delivery: z.enum(aiOrderingEvalStyles.delivery),
    naming: z.enum(aiOrderingEvalStyles.naming),
    tone: z.enum(aiOrderingEvalStyles.tone),
    options: z.enum(aiOrderingEvalStyles.options),
  }),
  endType: z.enum(aiOrderingEvalEndTypes),
  steps: z
    .array(
      z.object({
        text: evalTextSchema,
        kind: z.enum(aiOrderingEvalStepKinds),
        /** The rule a one-off task step comes from. */
        ruleName: aiOrderingEvalNameSchema.optional(),
        expectedCart: z.array(expectedLineSchema).max(50).optional(),
      }),
    )
    .min(1)
    .max(30),
  answers: z
    .array(
      z.object({
        productId: evalIdSchema,
        modifierId: evalIdSchema,
        optionIds: z.array(evalIdSchema).max(30),
      }),
    )
    .max(50)
    .optional(),
  maxTurns: z.number().int().min(1).max(100).optional(),
});

/**
 * How the simulated guest is told to choose a proposal card's options: taking
 * turns, on the card, or by typing to the assistant.
 */
export const aiOrderingEvalPickModes = ['alternate', 'click', 'talk'] as const;

/** A provider route and model, as `AI_ORDERING_PROVIDER` / `_MODEL` name them. */
const modelChoiceSchema = z.object({
  provider: evalIdSchema,
  model: evalIdSchema,
});

export const startAiOrderingEvalRunRequestSchema = z.object({
  storeId: evalIdSchema,
  goals: z.array(aiOrderingEvalGoalSchema).min(1).max(100),
  /** Assistant runs per conversation when a goal names none. */
  turnBudget: z.number().int().min(1).max(100).optional(),
  /** `alternate` when left out. */
  pickMode: z.enum(aiOrderingEvalPickModes).optional(),
  /** Either side falls back to the server's configured route. */
  models: z
    .object({
      assistant: modelChoiceSchema.optional(),
      simulator: modelChoiceSchema.optional(),
    })
    .optional(),
});

export const generateAiOrderingEvalGoalsRequestSchema = z.object({
  storeId: evalIdSchema,
  includeSoldOut: z.boolean().default(true),
  count: z.number().int().min(1).max(100).default(20),
  /**
   * The groups whose rules are tested. Left out, every built-in group; empty,
   * ordinary completed orders in the default style.
   */
  groupIds: z
    .array(aiOrderingEvalRefIdSchema)
    .max(50)
    .refine(
      (ids) => new Set(ids).size === ids.length,
      'groupIds must be distinct.',
    )
    .optional(),
});

export const aiOrderingEvalRunParamsSchema = z.object({
  runId: evalIdSchema,
});

export const aiOrderingEvalConversationParamsSchema = z.object({
  runId: evalIdSchema,
  conversationId: evalIdSchema,
});

/** How bad a problem is, mildest first. */
export const aiOrderingEvalProblemLevels = [
  'small',
  'medium',
  'large',
] as const;

/** Who caused a problem. Only the assistant's cost points. */
export const aiOrderingEvalProblemSides = ['assistant', 'guest'] as const;

/** How the simulated guest fell short: off its goal, or handled poorly. */
export const aiOrderingEvalGuestIssueTypes = ['missed', 'poor'] as const;

export type AiOrderingEvalGuestIssueType =
  (typeof aiOrderingEvalGuestIssueTypes)[number];

/** What a repeated problem is counted once per. */
export const aiOrderingEvalProblemScopes = [
  'product',
  'kind',
  'conversation',
] as const;

/**
 * What one stored result may hold, the model's and the admin's alike: the
 * admin saves the whole list back, so nothing beyond these may be stored.
 */
export const AI_ORDERING_EVAL_GRADE_LIMITS = {
  problems: 100,
  turnNumber: 1000,
  reasonLength: 500,
  guestIssues: 50,
  subjectLength: 120,
} as const;

const turnNumberSchema = z
  .number()
  .int()
  .min(1)
  .max(AI_ORDERING_EVAL_GRADE_LIMITS.turnNumber);

export const aiOrderingEvalProblemSchema = z
  .object({
    /** A problem type's id, as the run lists them in `problemTypes`. */
    type: evalIdSchema,
    /** Only for a type with levels. */
    level: z.enum(aiOrderingEvalProblemLevels).optional(),
    who: z.enum(aiOrderingEvalProblemSides),
    firstTurn: turnNumberSchema,
    lastTurn: turnNumberSchema,
    reason: z.string().trim().max(AI_ORDERING_EVAL_GRADE_LIMITS.reasonLength),
    /**
     * What the problem is about: a product id (or `none`) for a type counted
     * per product, a short label for one counted per kind.
     */
    subject: z
      .string()
      .trim()
      .max(AI_ORDERING_EVAL_GRADE_LIMITS.subjectLength)
      .optional(),
  })
  .refine((problem) => problem.lastTurn >= problem.firstTurn, {
    message: 'lastTurn must not be before firstTurn.',
    path: ['lastTurn'],
  });

/** The admin's result for one conversation: the whole problem list. */
export const saveAiOrderingEvalGradeRequestSchema = z.object({
  /** Left out, the admin says nothing of the guest. */
  guestValid: z.boolean().optional(),
  problems: z
    .array(aiOrderingEvalProblemSchema)
    .max(AI_ORDERING_EVAL_GRADE_LIMITS.problems),
});

/** The product `subject` of a problem that is about no one product. */
export const AI_ORDERING_EVAL_NO_PRODUCT = 'none';

export const listAiOrderingEvalRunsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).optional().default(1),
  pageSize: z.coerce.number().int().min(1).max(100).optional().default(20),
});

/**
 * - `pending`: accepted, not started yet.
 * - `interrupted`: the server stopped while it was pending or running. Rerun it.
 * - `failed`: stopped by an unexpected error, not by the simulator's own rules.
 */
export const aiOrderingEvalRunStatuses = [
  'pending',
  'running',
  'finished',
  'cancelled',
  'interrupted',
  'failed',
] as const;

/**
 * `pending` until it starts. A conversation the runner ended on its own rules
 * — even `budget_exceeded` — is `finished`; `stopReason` says how. One stopped
 * by a cancel, or never started because of one, is `cancelled`.
 */
export const aiOrderingEvalConversationStatuses = [
  'pending',
  'running',
  'finished',
  'cancelled',
  'interrupted',
  'failed',
] as const;

export const aiOrderingEvalStopReasons = [
  'done',
  'gave_up',
  'budget_exceeded',
  'stalled',
  'sim_format_error',
  'simulator_error',
  'assistant_error',
  'timeout',
  'cancelled',
  /** The runner itself failed: a defect, not the assistant or the guest. */
  'error',
] as const;

/**
 * Whether a conversation's final cart matched what its goal expected. The carts
 * are compared for a finished conversation whose goal says what to expect and
 * which stopped by `done`, `gave_up`, `stalled` or `budget_exceeded`; any other is
 * `ungraded`.
 */
export const aiOrderingEvalCartGrades = ['pass', 'fail', 'ungraded'] as const;

export type AiOrderingEvalCartGrade = (typeof aiOrderingEvalCartGrades)[number];
export type AiOrderingEvalGoal = z.infer<typeof aiOrderingEvalGoalSchema>;
export type AiOrderingEvalModelChoice = z.infer<typeof modelChoiceSchema>;
export type ListAiOrderingEvalModelsSuccessResponse = ApiSuccessResponse<{
  /** The models whose provider route is configured. */
  models: AiOrderingEvalModelChoice[];
  /**
   * What runs when the start request names neither side. A request naming only
   * the assistant has the guest follow that assistant, unless the guest has its
   * own route set. `assistant` is null when the server cannot start a run.
   */
  defaults: {
    assistant: AiOrderingEvalModelChoice | null;
    simulator: AiOrderingEvalModelChoice | null;
  };
}>;
export type StartAiOrderingEvalRunRequest = z.infer<
  typeof startAiOrderingEvalRunRequestSchema
>;
export type AiOrderingEvalRunParams = z.infer<
  typeof aiOrderingEvalRunParamsSchema
>;
export type GenerateAiOrderingEvalGoalsRequest = z.infer<
  typeof generateAiOrderingEvalGoalsRequestSchema
>;
export type AiOrderingEvalConversationParams = z.infer<
  typeof aiOrderingEvalConversationParamsSchema
>;
export type ListAiOrderingEvalRunsQuery = z.infer<
  typeof listAiOrderingEvalRunsQuerySchema
>;
export type AiOrderingEvalPickMode = (typeof aiOrderingEvalPickModes)[number];
export type AiOrderingEvalRunStatus =
  (typeof aiOrderingEvalRunStatuses)[number];
export type AiOrderingEvalConversationStatus =
  (typeof aiOrderingEvalConversationStatuses)[number];
export type AiOrderingEvalStopReason =
  (typeof aiOrderingEvalStopReasons)[number];

export type AiOrderingEvalProblemLevel =
  (typeof aiOrderingEvalProblemLevels)[number];
export type AiOrderingEvalProblemSide =
  (typeof aiOrderingEvalProblemSides)[number];
export type AiOrderingEvalProblemScope =
  (typeof aiOrderingEvalProblemScopes)[number];
export type AiOrderingEvalProblemInput = z.infer<
  typeof aiOrderingEvalProblemSchema
>;
export type SaveAiOrderingEvalGradeRequest = z.infer<
  typeof saveAiOrderingEvalGradeRequestSchema
>;

export type AiOrderingEvalProblemTypeDto = {
  id: string;
  name: string;
  countedPer: AiOrderingEvalProblemScope;
  hasLevels: boolean;
};

export type AiOrderingEvalProblemDto = {
  type: string;
  level?: AiOrderingEvalProblemLevel;
  who: AiOrderingEvalProblemSide;
  firstTurn: number;
  lastTurn: number;
  reason: string;
  subject?: string;
  /**
   * The points this entry takes off the assistant, with the points as they are
   * now. 0 for the guest's and for a repeat that is not counted.
   */
  points: number;
};

/**
 * - `graded`: it has a result, the admin's or the model's.
 * - `failed`: grading it failed and it has no result.
 * - `not_graded`: it can be graded and has not been.
 * - `skipped`: it did not really finish, so there is nothing to grade.
 */
export type AiOrderingEvalGradeStatus =
  | 'graded'
  | 'failed'
  | 'not_graded'
  | 'skipped';

export type AiOrderingEvalConversationGradingDto = {
  status: AiOrderingEvalGradeStatus;
  /** 0 to 100, computed when read. Present when `graded`. */
  score?: number;
  /**
   * False when the guest caused the final cart to differ from its goal; absent
   * when nothing has said.
   */
  guestValid?: boolean;
  /** The result shown is the admin's. */
  changed: boolean;
  /** Why the latest grading of it failed, when it did. */
  error?: string;
};

/**
 * One thing the simulated guest did badly. What the step is about is kept with
 * it, since a step number means something only inside its own goal.
 */
export type AiOrderingEvalGuestIssueDto = {
  type: AiOrderingEvalGuestIssueType;
  /** The step's number in the goal; null when it belongs to none. */
  step: number | null;
  /** Present when `step` is a number. */
  stepKind?: (typeof aiOrderingEvalStepKinds)[number];
  /** The one-off task's rule, when it is known. */
  ruleName?: string;
  reason: string;
};

export type AiOrderingEvalModelGradeDto = {
  /** Absent when the guest was not graded. */
  guestValid?: boolean;
  /** Absent on results stored with `guestReason`. */
  guestIssues?: AiOrderingEvalGuestIssueDto[];
  /** Results stored before issues: why `guestValid` is false. */
  guestReason?: string;
  score: number;
  problems: AiOrderingEvalProblemDto[];
  model: AiOrderingEvalModelChoice;
  /** Absent on results stored before graders had a version. */
  graderVersion?: string;
  gradedAt: string;
  /** Absent when the call reported no usage. */
  usage?: AiOrderingEvalSideUsageDto;
  /**
   * False when other graders, grader version, model or standard than today's
   * graded it, or the grader version was not recorded.
   */
  comparable: boolean;
};

export type AiOrderingEvalConversationGradingDetailDto =
  AiOrderingEvalConversationGradingDto & {
    /** The result in use's; an admin's result has neither. */
    guestIssues?: AiOrderingEvalGuestIssueDto[];
    guestReason?: string;
    /** The problems of the result in use: the admin's, else the model's. */
    problems?: AiOrderingEvalProblemDto[];
    /** The model's latest result. */
    modelResult?: AiOrderingEvalModelGradeDto;
  };

export const aiOrderingEvalGradingStatuses = [
  'running',
  'finished',
  /** Stopped by an unexpected error. */
  'failed',
  /** The server stopped while it was running. */
  'interrupted',
] as const;

export type AiOrderingEvalGradingStatus =
  (typeof aiOrderingEvalGradingStatuses)[number];

/** How many changed conversations one model result agrees with the admin on. */
export type AiOrderingEvalAgreementDto = {
  agreed: number;
  compared: number;
};

export type AiOrderingEvalRunGradingDto = {
  status: AiOrderingEvalGradingStatus | 'not_graded';
  /** Of the latest grading pass: conversations to grade, tried and failed. */
  total: number;
  done: number;
  failed: number;
  /** Over every graded conversation; null when there is none. */
  averageScore: number | null;
  /** Conversations whose result was changed by an admin. */
  changedCount: number;
  agreement?: {
    now: AiOrderingEvalAgreementDto;
    /** The model's previous result; absent before a second grading. */
    last?: AiOrderingEvalAgreementDto;
  };
  /**
   * Some model result is not comparable with one made today: another grader
   * version, model or standard.
   */
  notComparable: boolean;
  /**
   * The grader versions of the model's latest results, each once; `null` for
   * results stored without one.
   */
  graderVersions: (string | null)[];
  model?: AiOrderingEvalModelChoice;
  /** The latest grading pass, priced when read. Not part of the run's usage. */
  usage?: AiOrderingEvalSideUsageDto;
};

export type AiOrderingEvalRunSummaryDto = {
  id: string;
  organizationId: string;
  storeId: string;
  status: AiOrderingEvalRunStatus;
  /** The prompt version the assistant ran. */
  versionId: string;
  /** The simulated guest's. Absent on runs stored before it had one. */
  guestVersion?: string;
  models: {
    assistant: AiOrderingEvalModelChoice;
    simulator: AiOrderingEvalModelChoice;
  };
  turnBudget?: number;
  /** Absent on runs stored before it could be chosen. */
  pickMode?: AiOrderingEvalPickMode;
  goalCount: number;
  /** The run's conversations by status, counted when read. */
  counts: Record<AiOrderingEvalConversationStatus, number>;
  /** The conversations that have a stop reason, by it, counted when read. */
  stopReasonCounts: Partial<Record<AiOrderingEvalStopReason, number>>;
  /** The store's name as it is now. Absent when the store is gone. */
  storeName?: LocalizedStringDto;
  /** The run this one repeats, when it was started as a rerun. */
  rerunOfRunId?: string;
  createdByUserId: string;
  /** Why the run itself failed, when it did. */
  error?: string;
  startedAt?: string;
  finishedAt?: string;
  createdAt: string;
  updatedAt: string;
};

export type AiOrderingEvalConversationSummaryDto = {
  id: string;
  runId: string;
  /** The goal's position in the run, from 0. */
  index: number;
  goalId: string;
  locale: SupportedLocale;
  status: AiOrderingEvalConversationStatus;
  stopReason?: AiOrderingEvalStopReason;
  stopDetail?: string;
  assistantRuns: number;
  turnCount: number;
  /** Computed when read, on the run's menu. */
  cartGrade: AiOrderingEvalCartGrade;
  error?: string;
  startedAt?: string;
  finishedAt?: string;
  /** Absent when nothing was recorded. */
  usage?: AiOrderingEvalUsageDto;
  grading: AiOrderingEvalConversationGradingDto;
};

/** The tokens one model call used. */
export type AiOrderingEvalCallUsageDto = {
  inputTokens: number;
  outputTokens: number;
};

/** One side's tokens, priced when read. */
export type AiOrderingEvalSideUsageDto = AiOrderingEvalCallUsageDto & {
  calls: number;
  /** Calls not in the token counts, because they reported no usage. */
  callsWithoutUsage: number;
  /**
   * Approximate. `null` when unknown: the model has no price, or no call
   * reported its usage.
   */
  costUsd: number | null;
};

export type AiOrderingEvalUsageDto = {
  assistant?: AiOrderingEvalSideUsageDto;
  simulator: AiOrderingEvalSideUsageDto;
};

export type AiOrderingEvalRunUsageDto = AiOrderingEvalUsageDto & {
  /** Conversations no longer pending whose usage is not in the sums. */
  conversationsWithoutUsage: number;
};

export type AiOrderingEvalRunDetailDto = AiOrderingEvalRunSummaryDto & {
  /** Summed over the conversations that have usage; absent when none has. */
  usage?: AiOrderingEvalRunUsageDto;
  goals: AiOrderingEvalGoal[];
  /** The menu as read when the run started; every conversation saw this one. */
  menu: PublicMenuDto;
  /**
   * The unchanging opening of the assistant's prompt, once per distinct text
   * across the run. A conversation's trace points at it by hash.
   */
  promptPreludes: AiOrderingPromptPreludeDto[];
  conversations: AiOrderingEvalConversationSummaryDto[];
  grading: AiOrderingEvalRunGradingDto;
  /** The problem types a result can list. */
  problemTypes: AiOrderingEvalProblemTypeDto[];
};

export type AiOrderingEvalChoiceAnswerDto = {
  promptId: string;
  optionId: string;
};

export type AiOrderingEvalTurnEventDto =
  | {
      type: 'simulator';
      /** The guest model's text as written, ending marker included. */
      raw: string;
      reply: {
        message: string;
        /** The guest ended the conversation, submitting the order or not. */
        leaves: boolean;
        /**
         * True when it ended by submitting the order. Stored conversations
         * from before the submit marker lack it.
         */
        submits?: boolean;
        /** True when the guest gave up. */
        givesUp?: boolean;
        /** The card markers the reply held, by the names the guest wrote. */
        card?: {
          decisions: ('accept' | 'reject')[];
          picks: { item: string; choice: string; option: string }[];
          malformedPicks: string[];
        };
        /**
         * The guest's notes to itself, never sent to the assistant. Absent
         * when it wrote none.
         */
        notes?: string[];
      };
      attempts: number;
      durationMs: number;
    }
  | {
      type: 'assistant';
      message: string;
      answer?: AiOrderingEvalChoiceAnswerDto;
      response: AiOrderingResponse;
      durationMs: number;
    }
  | {
      type: 'decision';
      proposalId: string;
      /** What the simulated guest chose on the proposal card. */
      decision: 'accept' | 'reject';
      /** The choices the guest answered on the card, by id. */
      resolvedChoices?: {
        operationId: string;
        modifierId: string;
        optionIds: string[];
      }[];
      reply?: string;
      /** Text written beside the accept was to be sent after it. */
      messageFollows?: boolean;
      durationMs: number;
    }
  | {
      /** No longer recorded; kept so stored conversations still read. */
      type: 'guard';
      kind: 'end_after_answer';
      detail: string;
    };

export type AiOrderingEvalCartLineDto = {
  itemId: string;
  productId: string;
  quantity: number;
  optionIds: string[];
};

/** A line the goal expects, with the product's option defaults filled in. */
export type AiOrderingEvalExpectedLineDto = {
  productId: string;
  quantity: number;
  optionIds: string[];
};

export type AiOrderingEvalTurnDto = {
  turnNumber: number;
  events: AiOrderingEvalTurnEventDto[];
  /** The guest's own cart lines once the turn was done. */
  cartAfter: AiOrderingEvalCartLineDto[];
};

/**
 * One message of an assistant model call.
 *
 * A message that is part of a prompt prelude carries `prelude` instead of its
 * text: the text is in the run's `promptPreludes` under that hash.
 */
export type AiOrderingEvalTraceMessageDto = {
  role: string;
  content?: string;
  prelude?: { hash: string; part: 'core_instructions' | 'store_data' };
  toolCalls?: { name: string; args: unknown }[];
  toolCallId?: string;
};

export type AiOrderingEvalTraceRunDto = {
  turnNumber: number;
  run: 'send' | 'decide';
  calls: {
    callNumber: number;
    toolNames: string[];
    messages: AiOrderingEvalTraceMessageDto[];
    output?: AiOrderingEvalTraceMessageDto;
    error?: string;
    usage?: AiOrderingEvalCallUsageDto;
  }[];
};

/**
 * One message of the simulated guest's model call. `ref: 'brief'` stands for
 * the conversation's `brief`, which opens every call and is stored once.
 */
export type AiOrderingEvalGuestTraceMessageDto = {
  role: string;
  content?: string;
  ref?: 'brief';
};

export type AiOrderingEvalGuestTraceTurnDto = {
  turnNumber: number;
  /** One per model call; a retry after an invalid reply is the next call. */
  calls: {
    callNumber: number;
    messages: AiOrderingEvalGuestTraceMessageDto[];
    output?: AiOrderingEvalGuestTraceMessageDto;
    error?: string;
    usage?: AiOrderingEvalCallUsageDto;
  }[];
};

/** What one grader was sent, and one raw answer per call that returned. */
export type AiOrderingEvalGraderTranscriptDto = {
  instructions: string;
  input: string;
  answers: string[];
};

/**
 * What the latest grading attempt sent the graders, and their raw answers.
 * `assistant` is absent when the guest grader did not succeed. Attempts stored before
 * the graders were split hold one grader's fields at the top.
 */
export type AiOrderingEvalGradingTranscriptDto = { at: string } & (
  | {
      guest: AiOrderingEvalGraderTranscriptDto;
      assistant?: AiOrderingEvalGraderTranscriptDto;
    }
  | AiOrderingEvalGraderTranscriptDto
);

export type AiOrderingEvalConversationDetailDto = Omit<
  AiOrderingEvalConversationSummaryDto,
  'grading'
> & {
  grading: AiOrderingEvalConversationGradingDetailDto;
  /** Absent on conversations graded before transcripts were stored. */
  gradingTranscript?: AiOrderingEvalGradingTranscriptDto;
  goal: AiOrderingEvalGoal;
  seed: number;
  models: { simulator?: string; assistant?: string };
  /** The brief the guest model was given. Present once it finished. */
  brief?: string;
  turns: AiOrderingEvalTurnDto[];
  invalidOutputs: {
    turnNumber: number;
    attempt: number;
    raw: string;
    error: string;
  }[];
  finalOwnCart: AiOrderingEvalCartLineDto[];
  /** Absent when the goal does not say how the cart should end. */
  expectedFinalCart?: AiOrderingEvalExpectedLineDto[];
  /**
   * Every assistant model call: prompts and tool calls. Kept apart from the
   * turns so a merchant-facing read can leave it out whole.
   */
  trace?: AiOrderingEvalTraceRunDto[];
  /**
   * The simulated guest's own model calls, per turn: prompt, output and
   * retries. Super admin only, like `trace`. The menu is not in the guest's
   * prompt (the run's `menu` holds it once); the brief that opens every call
   * is `brief` above.
   */
  simulatorTrace?: AiOrderingEvalGuestTraceTurnDto[];
};

/** Why a selected rule is in no goal of the batch. */
export type AiOrderingEvalUncoveredReason =
  /** A sold-out rule in a batch that leaves sold-out items out. */
  | 'sold_out_not_included'
  /** A sold-out rule on a menu with nothing sold out. */
  | 'nothing_sold_out'
  /** The menu has too few orderable products for the rule, or for any goal. */
  | 'menu_too_small'
  /** No orderable product has an option that can be changed. */
  | 'no_changeable_option'
  /** Other rules, or other values of the style, took every goal. */
  | 'not_enough_goals'
  /** A style value that was drawn, but no goal ended up using it. */
  | 'dropped';

export type AiOrderingEvalRuleCoverageDto = {
  id: string;
  name: string;
  /** Goals carrying the rule, repeats not counted. */
  count: number;
  /** Present only when `count` is 0. */
  reason?: AiOrderingEvalUncoveredReason;
};

/** What a generated batch of goals covers. */
export type AiOrderingEvalGoalCoverageDto = {
  /** Goals drawn. */
  sampled: number;
  /** Goals the menu could not fill. */
  skipped: number;
  /** Every selected rule, those in no goal included. */
  rules: AiOrderingEvalRuleCoverageDto[];
  /** Tested rules seen together with a value of a selected style. */
  stylePairs: {
    ruleId: string;
    style: AiOrderingEvalStyle;
    value: string;
    count: number;
  }[];
  /** Styles with no rule selected whose plain default some goal used. */
  defaultStyles: AiOrderingEvalStyle[];
  /** Goals by the number of different products on their list. */
  sizes: Record<string, number>;
  /** Goals that asked for more products than the menu offers. */
  cappedByMenu: number;
  /** Lines by the quantity they were first ordered at. */
  quantities: Record<string, number>;
  optionPairs: {
    choice: string;
    said: 'say_all' | 'wait_to_be_asked';
    count: number;
    /** Whether any orderable product can be chosen this way. */
    onMenu: boolean;
  }[];
  neverPicked: { id: string; name: string }[];
  unorderable: { id: string; name: string }[];
};

export type GenerateAiOrderingEvalGoalsSuccessResponse = ApiSuccessResponse<{
  goals: AiOrderingEvalGoal[];
  coverage: AiOrderingEvalGoalCoverageDto;
  /** The menu the goals were drawn from. */
  menu: PublicMenuDto;
}>;

export type StartAiOrderingEvalRunSuccessResponse = ApiSuccessResponse<{
  run: AiOrderingEvalRunSummaryDto;
}>;

export type ListAiOrderingEvalRunsSuccessResponse = ApiSuccessResponse<{
  runs: AiOrderingEvalRunSummaryDto[];
  total: number;
  page: number;
  pageSize: number;
}>;

export type GetAiOrderingEvalRunSuccessResponse = ApiSuccessResponse<{
  run: AiOrderingEvalRunDetailDto;
}>;

export type CancelAiOrderingEvalRunSuccessResponse = ApiSuccessResponse<{
  run: AiOrderingEvalRunSummaryDto;
}>;

export type GetAiOrderingEvalConversationSuccessResponse = ApiSuccessResponse<{
  conversation: AiOrderingEvalConversationDetailDto;
}>;

export type StartAiOrderingEvalGradingSuccessResponse = ApiSuccessResponse<{
  grading: AiOrderingEvalRunGradingDto;
}>;
