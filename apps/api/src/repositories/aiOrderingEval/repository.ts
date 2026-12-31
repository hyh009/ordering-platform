import {
  aiOrderingEvalConversationMongoRepository,
  aiOrderingEvalRunMongoRepository,
} from '@src/repositories/aiOrderingEval/mongo.repository';

import type {
  AiOrderingEvalConversationStatus,
  AiOrderingEvalRunStatus,
} from '@repo/shared';
import type { AiOrderingPromptPrelude } from '@src/models/aiOrdering/model';
import type {
  AiOrderingEvalAdminGrade,
  AiOrderingEvalConversationEntity,
  AiOrderingEvalConversationGrading,
  AiOrderingEvalGradingTranscript,
  AiOrderingEvalKeptAssistant,
  AiOrderingEvalKeptGuest,
  AiOrderingEvalConversationSummary,
  AiOrderingEvalModelGrade,
  AiOrderingEvalRunCounts,
  AiOrderingEvalRunEntity,
  AiOrderingEvalRunGrading,
} from '@src/models/aiOrderingEval/model';
import type { SimulatorTurnRecord } from '@src/modules/aiOrdering/evaluation/simulator/types';

export type CreateAiOrderingEvalRunInput = Omit<
  AiOrderingEvalRunEntity,
  'createdAt' | 'updatedAt' | 'promptPreludes'
>;

export type UpdateAiOrderingEvalRunInput = Partial<
  Pick<AiOrderingEvalRunEntity, 'status' | 'startedAt' | 'finishedAt' | 'error'>
>;

export type AiOrderingEvalRunRepository = {
  create(input: CreateAiOrderingEvalRunInput): Promise<AiOrderingEvalRunEntity>;
  findById(runId: string): Promise<AiOrderingEvalRunEntity | null>;
  /** Newest first. */
  list(input: {
    skip: number;
    limit: number;
  }): Promise<AiOrderingEvalRunEntity[]>;
  count(): Promise<number>;
  /**
   * Writes `update` only while the run's status is one of `whenStatus`, so a
   * cancel and the run's own last write cannot overwrite each other. `null`
   * when the run was not in one of them.
   */
  update(
    runId: string,
    update: UpdateAiOrderingEvalRunInput,
    whenStatus: readonly AiOrderingEvalRunStatus[],
  ): Promise<AiOrderingEvalRunEntity | null>;
  /** Adds each prelude whose hash the run does not hold yet. */
  addPromptPreludes(
    runId: string,
    preludes: AiOrderingPromptPrelude[],
  ): Promise<void>;
  /** Every run that is pending or running, as `interrupted`. Returns their ids. */
  interruptActive(now: Date): Promise<string[]>;
  /**
   * Writes a new grading pass unless one is running. `false` when one is: the
   * check and the write are one step, so two starts cannot both pass.
   */
  startGrading(
    runId: string,
    grading: AiOrderingEvalRunGrading,
  ): Promise<boolean>;
  /**
   * Writes only while that same pass — the one with its `startedAt` — is
   * `running`; `false` otherwise.
   */
  updateGrading(
    runId: string,
    grading: AiOrderingEvalRunGrading,
  ): Promise<boolean>;
  /** Every running grading, as `interrupted`. Returns how many. */
  interruptGrading(now: Date): Promise<number>;
};

export type CreateAiOrderingEvalConversationInput = Pick<
  AiOrderingEvalConversationEntity,
  'id' | 'runId' | 'index' | 'goal'
>;

export type FinishAiOrderingEvalConversationInput = Pick<
  AiOrderingEvalConversationEntity,
  | 'status'
  | 'models'
  | 'brief'
  | 'turns'
  | 'invalidOutputs'
  | 'assistantRuns'
  | 'stopReason'
  | 'stopDetail'
  | 'finalOwnCart'
  | 'usage'
  | 'trace'
  | 'simulatorTrace'
  | 'finishedAt'
>;

/** What a failed conversation kept from before it failed. */
export type AiOrderingEvalConversationPartial = Partial<
  Omit<FinishAiOrderingEvalConversationInput, 'status' | 'finishedAt'>
>;

export type AiOrderingEvalConversationRepository = {
  /** All `pending`, in one write. */
  createMany(input: CreateAiOrderingEvalConversationInput[]): Promise<void>;
  /** In goal order, without the bulky fields. */
  listByRun(runId: string): Promise<AiOrderingEvalConversationSummary[]>;
  findById(input: {
    runId: string;
    conversationId: string;
  }): Promise<AiOrderingEvalConversationEntity | null>;
  /** Each run's conversations by status and by stop reason, in one read. */
  countByRun(runIds: string[]): Promise<Map<string, AiOrderingEvalRunCounts>>;
  /** Starts a pending conversation. `false` when it was no longer pending. */
  markRunning(conversationId: string, startedAt: Date): Promise<boolean>;
  appendTurn(conversationId: string, turn: SimulatorTurnRecord): Promise<void>;
  finish(
    conversationId: string,
    input: FinishAiOrderingEvalConversationInput,
  ): Promise<void>;
  /** Only while the conversation is `running`; `partial` is what it collected. */
  fail(
    conversationId: string,
    error: string,
    finishedAt: Date,
    partial?: AiOrderingEvalConversationPartial,
  ): Promise<void>;
  /** Moves one run's conversations from one status to another. */
  setStatusByRun(input: {
    runIds: string[];
    from: AiOrderingEvalConversationStatus;
    to: AiOrderingEvalConversationStatus;
    at: Date;
  }): Promise<void>;
  /** A new model result, with the one it replaces. Clears a failure and a kept guest. */
  saveModelGrade(
    conversationId: string,
    latest: AiOrderingEvalModelGrade,
    previous: AiOrderingEvalModelGrade | undefined,
  ): Promise<void>;
  /** Replaces an earlier kept guest. */
  saveKeptGuest(
    conversationId: string,
    keptGuest: AiOrderingEvalKeptGuest,
  ): Promise<void>;
  /** Replaces an earlier kept assistant. */
  saveKeptAssistant(
    conversationId: string,
    keptAssistant: AiOrderingEvalKeptAssistant,
  ): Promise<void>;
  /** Leaves the earlier results as they are. */
  saveGradeFailure(
    conversationId: string,
    failure: NonNullable<AiOrderingEvalConversationGrading['failure']>,
  ): Promise<void>;
  /** Replaces the earlier attempt's. */
  saveGradingTranscript(
    conversationId: string,
    transcript: AiOrderingEvalGradingTranscript,
  ): Promise<void>;
  /** `null` removes the admin's result. */
  saveAdminGrade(
    conversationId: string,
    admin: AiOrderingEvalAdminGrade | null,
  ): Promise<void>;
};

export const aiOrderingEvalRunRepository: AiOrderingEvalRunRepository =
  aiOrderingEvalRunMongoRepository;

export const aiOrderingEvalConversationRepository: AiOrderingEvalConversationRepository =
  aiOrderingEvalConversationMongoRepository;
