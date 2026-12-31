import type {
  AiOrderingEvalConversationStatus,
  AiOrderingEvalGradingStatus,
  AiOrderingEvalGuestIssueType,
  AiOrderingEvalModelChoice,
  AiOrderingEvalPickMode,
  AiOrderingEvalProblemLevel,
  AiOrderingEvalProblemSide,
  AiOrderingEvalRunStatus,
  PublicMenuDto,
} from '@repo/shared';
import type { AiOrderingPromptPrelude } from '@src/models/aiOrdering/model';
import type { AiOrderingEvalProblemType } from '@src/modules/aiOrdering/evaluation/conversationGrading/problemTypes';
import type {
  SimulatorAssistantRunTrace,
  SimulatorCartLine,
  SimulatorGoal,
  SimulatorGuestTurnTrace,
  SimulatorStepKind,
  SimulatorInvalidOutput,
  SimulatorStopReason,
  SimulatorTraceMessage,
  SimulatorTurnRecord,
  SimulatorUsage,
  SimulatorUsageTotals,
} from '@src/modules/aiOrdering/evaluation/simulator/types';
import type { AiOrderingTokenUsage } from '@src/modules/aiOrdering/runtime/tokenUsage';

/** One problem a grading lists. */
export type AiOrderingEvalProblem = {
  type: string;
  level?: AiOrderingEvalProblemLevel;
  who: AiOrderingEvalProblemSide;
  firstTurn: number;
  lastTurn: number;
  reason: string;
  /** A product id (or `none`), or the kind's label; see the type's scope. */
  subject?: string;
};

/** `step` is null, and the rest about it absent, for an issue of no step. */
export type AiOrderingEvalGuestIssue = {
  type: AiOrderingEvalGuestIssueType;
  step: number | null;
  stepKind?: SimulatorStepKind;
  ruleName?: string;
  reason: string;
};

export type AiOrderingEvalGradeResult = {
  /**
   * False when the guest caused the final cart to differ from its goal. Absent
   * when nothing has said: the guest grader did not succeed.
   */
  guestValid?: boolean;
  /** The guest's shortcomings, valid or not. The grading model's results only. */
  guestIssues?: AiOrderingEvalGuestIssue[];
  /** Why `guestValid` is false, on results stored before `guestIssues`. */
  guestReason?: string;
  problems: AiOrderingEvalProblem[];
};

/** A model's result, with what it was graded by. */
export type AiOrderingEvalModelGrade = AiOrderingEvalGradeResult & {
  model: AiOrderingEvalModelChoice;
  /** A copy of the standard and points as they were. */
  standard: AiOrderingEvalProblemType[];
  /** Summed over the calls that made this result. */
  usage?: AiOrderingTokenUsage;
  /** How many calls made it. Absent on results stored with one grader. */
  calls?: number;
  /** Made by separate guest and assistant graders. Absent on earlier results. */
  splitGraders?: true;
  /** Absent on results stored before graders had a version. */
  graderVersion?: string;
  gradedAt: Date;
};

export type AiOrderingEvalAdminGrade = AiOrderingEvalGradeResult & {
  updatedByUserId: string;
  updatedAt: Date;
};

/** What one grader was sent, and one raw answer per call that returned. */
export type AiOrderingEvalGraderTranscript = {
  instructions: string;
  input: string;
  answers: string[];
};

/**
 * The guest result of a grading whose assistant grader did not succeed, kept so
 * the next attempt does not ask again. Reused only while the model, the
 * grader version, the instructions and the input are the same.
 */
export type AiOrderingEvalKeptGuest = AiOrderingEvalGraderTranscript & {
  guestValid: boolean;
  guestIssues?: AiOrderingEvalGuestIssue[];
  model: AiOrderingEvalModelChoice;
  graderVersion?: string;
  usage?: AiOrderingTokenUsage;
  calls: number;
};

/**
 * The assistant result of a grading whose guest grader did not succeed, kept so
 * the next attempt asks only the guest's. Reused as the kept guest is.
 */
export type AiOrderingEvalKeptAssistant = AiOrderingEvalGraderTranscript & {
  problems: AiOrderingEvalProblem[];
  model: AiOrderingEvalModelChoice;
  graderVersion?: string;
  calls: number;
  usage?: AiOrderingTokenUsage;
};

/** A conversation's gradings. Scores are not stored. */
export type AiOrderingEvalConversationGrading = {
  latest?: AiOrderingEvalModelGrade;
  /** The model's result before `latest`. */
  previous?: AiOrderingEvalModelGrade;
  /** When present, the result in use. Grading again leaves it alone. */
  admin?: AiOrderingEvalAdminGrade;
  /** The latest attempt, when it failed. */
  failure?: { error: string; at: Date };
};

/**
 * What the latest grading attempt sent and got back, super admin only. Stored
 * as sent: the prompt format changes, so it cannot be rebuilt later. Kept when
 * the attempt failed. `assistant` is absent when the guest grader did not succeed;
 * attempts stored with one grader hold its fields at the top.
 */
export type AiOrderingEvalGradingTranscript = { at: Date } & (
  | {
      guest: AiOrderingEvalGraderTranscript;
      assistant?: AiOrderingEvalGraderTranscript;
    }
  | AiOrderingEvalGraderTranscript
);

/** The latest grading pass over a run. */
export type AiOrderingEvalRunGrading = {
  status: AiOrderingEvalGradingStatus;
  model: AiOrderingEvalModelChoice;
  total: number;
  done: number;
  failed: number;
  usage: SimulatorUsageTotals;
  startedAt: Date;
  finishedAt?: Date;
};

/**
 * One batch of simulated conversations against one store.
 *
 * Holds what the batch needs to be read — and rerun — without the code that
 * started it: the goals, the menu as it was read at start, and the model
 * choices. The conversations themselves live in their own collection, one
 * document each, so a long batch never grows one document past its limit.
 */
export type AiOrderingEvalRunEntity = {
  id: string;
  organizationId: string;
  storeId: string;
  status: AiOrderingEvalRunStatus;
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
  goals: SimulatorGoal[];
  /** The public menu read once at start: every conversation saw this one. */
  menu: PublicMenuDto;
  /**
   * The unchanging opening of the assistant's prompt, once per distinct text
   * across the batch. Each stored model call points here instead of repeating
   * the core instructions and the menu on every call.
   */
  promptPreludes: AiOrderingPromptPrelude[];
  /** Absent until the run is graded for the first time. */
  grading?: AiOrderingEvalRunGrading;
  rerunOfRunId?: string;
  createdByUserId: string;
  error?: string;
  startedAt?: Date;
  finishedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
};

/** A stored trace message: its text, or a pointer into a run's prelude. */
export type AiOrderingEvalTraceMessage = {
  role: string;
  content?: string;
  prelude?: { hash: string; part: AiOrderingEvalPreludePart };
  toolCalls?: { name: string; args: unknown }[];
  toolCallId?: string;
};

export type AiOrderingEvalPreludePart = 'core_instructions' | 'store_data';

export type AiOrderingEvalTraceRun = {
  turnNumber: number;
  run: 'send' | 'decide';
  calls: {
    callNumber: number;
    toolNames: string[];
    messages: AiOrderingEvalTraceMessage[];
    output?: AiOrderingEvalTraceMessage;
    error?: string;
    usage?: AiOrderingTokenUsage;
  }[];
};

/**
 * A stored message of the simulated guest's model call: its text, or `brief`
 * when it is the conversation's brief, which opens every call and is stored
 * once on the conversation.
 */
export type AiOrderingEvalGuestTraceMessage = {
  role: string;
  content?: string;
  ref?: 'brief';
};

export type AiOrderingEvalGuestTurnTrace = {
  turnNumber: number;
  calls: {
    callNumber: number;
    messages: AiOrderingEvalGuestTraceMessage[];
    output?: AiOrderingEvalGuestTraceMessage;
    error?: string;
    usage?: AiOrderingTokenUsage;
  }[];
};

/**
 * One simulated conversation of a run.
 *
 * Created `pending` with the run, so a goal that never started is still on
 * record. Turns are appended as they finish; the rest is written once, when
 * the conversation ends.
 */
export type AiOrderingEvalConversationEntity = {
  id: string;
  runId: string;
  /** The goal's position in the run, from 0. */
  index: number;
  goal: SimulatorGoal;
  status: AiOrderingEvalConversationStatus;
  models?: { simulator?: string; assistant?: string };
  brief?: string;
  turns: SimulatorTurnRecord[];
  invalidOutputs: SimulatorInvalidOutput[];
  assistantRuns: number;
  stopReason?: SimulatorStopReason;
  stopDetail?: string;
  finalOwnCart: SimulatorCartLine[];
  /** Token totals. Absent until the end, and on conversations stored earlier. */
  usage?: SimulatorUsage;
  /** Prompts and tool calls. Kept apart from the turns: super admin only. */
  trace?: AiOrderingEvalTraceRun[];
  /**
   * The simulated guest's own model calls per turn, super admin only. The
   * menu is not part of what the guest is sent, and the run already holds it
   * once (`menu` above); what repeats on every call is the brief, which is
   * `brief` here and referenced by `ref` from the messages.
   */
  simulatorTrace?: AiOrderingEvalGuestTurnTrace[];
  grading?: AiOrderingEvalConversationGrading;
  /** Apart from `grading`, which lists load. */
  gradingTranscript?: AiOrderingEvalGradingTranscript;
  /** As the transcript is. Removed once a full result is saved. */
  gradingKeptGuest?: AiOrderingEvalKeptGuest;
  gradingKeptAssistant?: AiOrderingEvalKeptAssistant;
  error?: string;
  startedAt?: Date;
  finishedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
};

/**
 * A conversation as a run's list reads it: everything but the turns, the trace
 * and the other bulky fields, with the turns counted instead. The final cart
 * stays, for grading.
 */
export type AiOrderingEvalConversationSummary = Omit<
  AiOrderingEvalConversationEntity,
  | 'turns'
  | 'trace'
  | 'simulatorTrace'
  | 'invalidOutputs'
  | 'brief'
  | 'models'
  | 'gradingTranscript'
  | 'gradingKeptGuest'
  | 'gradingKeptAssistant'
> & { turnCount: number };

/**
 * The guest's trace as stored: a message that is exactly the conversation's
 * brief becomes a pointer to it, so the brief is kept once, not once per call.
 * Matching is on the exact text that was sent.
 */
export function compactAiOrderingEvalGuestTrace(
  trace: SimulatorGuestTurnTrace[],
  brief: string,
): AiOrderingEvalGuestTurnTrace[] {
  const compact = (
    message: SimulatorTraceMessage,
  ): AiOrderingEvalGuestTraceMessage =>
    message.content === brief
      ? { role: message.role, ref: 'brief' }
      : { role: message.role, content: message.content };

  return trace.map((turn) => ({
    turnNumber: turn.turnNumber,
    calls: turn.calls.map((call) => ({
      callNumber: call.callNumber,
      messages: call.messages.map(compact),
      ...(call.output ? { output: compact(call.output) } : {}),
      ...(call.error !== undefined ? { error: call.error } : {}),
      ...(call.usage ? { usage: { ...call.usage } } : {}),
    })),
  }));
}

/**
 * A trace as stored: every message that repeats a prelude's core instructions
 * or store data is replaced by a pointer to that prelude, so each model call
 * keeps only what changes from call to call.
 *
 * A message that matches no prelude keeps its text. Matching is on the exact
 * text, which is what was sent, so nothing a reader needs is lost.
 *
 * `replaced` counts the messages swapped for a pointer, so a caller can tell
 * that a changed prompt format stopped matching: storage then grows silently.
 */
export function compactAiOrderingEvalTrace(
  trace: SimulatorAssistantRunTrace[],
  preludes: AiOrderingPromptPrelude[],
): { trace: AiOrderingEvalTraceRun[]; replaced: number; calls: number } {
  let replaced = 0;
  let calls = 0;
  const known = new Map<
    string,
    { hash: string; part: AiOrderingEvalPreludePart }
  >();

  for (const prelude of preludes) {
    known.set(prelude.coreInstructions, {
      hash: prelude.hash,
      part: 'core_instructions',
    });
    known.set(prelude.storeData, { hash: prelude.hash, part: 'store_data' });
  }

  const compact = (
    message: SimulatorTraceMessage,
  ): AiOrderingEvalTraceMessage => {
    const prelude = message.content ? known.get(message.content) : undefined;

    if (!prelude) {
      return { ...message };
    }

    const { content: _content, ...rest } = message;
    void _content;
    replaced += 1;
    return { ...rest, prelude: { ...prelude } };
  };

  const compacted = trace.map((run) => ({
    turnNumber: run.turnNumber,
    run: run.run,
    calls: run.calls.map((call) => {
      calls += 1;

      return {
        callNumber: call.callNumber,
        toolNames: [...call.toolNames],
        messages: call.messages.map(compact),
        ...(call.output ? { output: { ...call.output } } : {}),
        ...(call.error !== undefined ? { error: call.error } : {}),
        ...(call.usage ? { usage: { ...call.usage } } : {}),
      };
    }),
  }));

  return { trace: compacted, replaced, calls };
}

/** A run's conversations by status. */
export type AiOrderingEvalStatusCounts = Record<
  AiOrderingEvalConversationStatus,
  number
>;

/** A run's conversations by stop reason; those still going have none. */
export type AiOrderingEvalStopReasonCounts = Partial<
  Record<SimulatorStopReason, number>
>;

/** Both counts of one run's conversations, only the values present. */
export type AiOrderingEvalRunCounts = {
  status: Partial<AiOrderingEvalStatusCounts>;
  stopReason: AiOrderingEvalStopReasonCounts;
};

export function emptyAiOrderingEvalStatusCounts(): AiOrderingEvalStatusCounts {
  return {
    pending: 0,
    running: 0,
    finished: 0,
    cancelled: 0,
    interrupted: 0,
    failed: 0,
  };
}
