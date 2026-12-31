import { randomUUID } from 'node:crypto';

import {
  toAiOrderingEvalConversationDetailDto,
  toAiOrderingEvalRunDetailDto,
  toAiOrderingEvalRunSummaryDto,
} from '@src/models/aiOrderingEval/mapper';
import {
  compactAiOrderingEvalGuestTrace,
  compactAiOrderingEvalTrace,
  emptyAiOrderingEvalStatusCounts,
} from '@src/models/aiOrderingEval/model';
import { gradeFinalCart } from '@src/modules/aiOrdering/evaluation/grading';
import { runSimulatedConversation } from '@src/modules/aiOrdering/evaluation/simulator';
import { expectedFinalCart } from '@src/modules/aiOrdering/evaluation/simulator/expectedCart';
import { AI_ORDERING_EVAL_GUEST_VERSION } from '@src/modules/aiOrdering/evaluation/versions';
import {
  aiOrderingEvalConversationRepository,
  aiOrderingEvalRunRepository,
} from '@src/repositories/aiOrderingEval/repository';
import { storeRepository } from '@src/repositories/store/repository';
import { aiOrderingEvalService } from '@src/services/aiOrderingEval.service';
import { ERROR_CODES } from '@src/utils/errorCode.js';
import { ConflictError, NotFoundError } from '@src/utils/errors';
import { logger } from '@src/utils/logger';

import type {
  AiOrderingEvalConversationDetailDto,
  AiOrderingEvalGoal,
  AiOrderingEvalPickMode,
  AiOrderingEvalRunDetailDto,
  AiOrderingEvalRunSummaryDto,
  ListAiOrderingEvalRunsQuery,
  LocalizedStringDto,
  StartAiOrderingEvalRunRequest,
} from '@repo/shared';
import type { AiOrderingPromptPrelude } from '@src/models/aiOrdering/model';
import type {
  AiOrderingEvalConversationSummary,
  AiOrderingEvalRunEntity,
  AiOrderingEvalStatusCounts,
  AiOrderingEvalStopReasonCounts,
  AiOrderingEvalTraceRun,
} from '@src/models/aiOrderingEval/model';
import type {
  SimulatorConversationRecord,
  SimulatorGoal,
} from '@src/modules/aiOrdering/evaluation/simulator';
import type {
  AiOrderingEvalConversationPartial,
  AiOrderingEvalConversationRepository,
  FinishAiOrderingEvalConversationInput,
  AiOrderingEvalRunRepository,
} from '@src/repositories/aiOrderingEval/repository';
import type { StoreRepository } from '@src/repositories/store/repository';
import type {
  AiOrderingEvalAssistant,
  AiOrderingEvalModelRequest,
  AiOrderingEvalModels,
  AiOrderingEvalService,
  AiOrderingEvalStoreSnapshot,
} from '@src/services/aiOrderingEval.service';

export type AiOrderingEvalRunServiceDeps = {
  runs: AiOrderingEvalRunRepository;
  conversations: AiOrderingEvalConversationRepository;
  stores: Pick<StoreRepository, 'findByIds'>;
  evaluation: Pick<
    AiOrderingEvalService,
    'loadStoreSnapshot' | 'resolveModels' | 'createSimulatorAssistant'
  >;
  runConversation: typeof runSimulatedConversation;
  newId: (prefix: string) => string;
  now: () => Date;
};

type LaunchInput = {
  storeId: string;
  goals: SimulatorGoal[];
  turnBudget?: number | undefined;
  pickMode?: AiOrderingEvalPickMode | undefined;
  models?: AiOrderingEvalModelRequest | undefined;
  rerunOfRunId?: string;
  createdByUserId: string;
};

/** What a runner record leaves in storage, apart from status and end time. */
type StoredConversationRecord = Omit<
  FinishAiOrderingEvalConversationInput,
  'status' | 'finishedAt'
>;

/** A run that can still change: started or about to. */
const ACTIVE_STATUSES = ['pending', 'running'] as const;

const errorText = (error: unknown) =>
  error instanceof Error ? `${error.name}: ${error.message}` : String(error);

/**
 * Batches of simulated guests against a real store, run in the background of
 * this API process and stored as they go.
 *
 * A run is accepted with every conversation created `pending`, then worked
 * through one conversation at a time. Each finished turn is written as it
 * happens, so a run can be read while it is going; the rest of a conversation
 * is written when it ends. A server stop leaves a run `interrupted` (see
 * `interruptActive`); a rerun repeats its goals as a new run.
 */
export class AiOrderingEvalRunService {
  /** Runs this process is executing, by id: what a cancel aborts. */
  private readonly active = new Map<string, AbortController>();

  constructor(private readonly deps: AiOrderingEvalRunServiceDeps) {}

  public async startRun(
    request: StartAiOrderingEvalRunRequest,
    createdByUserId: string,
  ): Promise<AiOrderingEvalRunSummaryDto> {
    return this.launch({
      storeId: request.storeId,
      goals: request.goals.map(toSimulatorGoal),
      turnBudget: request.turnBudget,
      pickMode: request.pickMode,
      models: request.models,
      createdByUserId,
    });
  }

  /**
   * The same goals, model choices and turn budget as a new run, on the store's
   * menu as it is now: a regression check, or a retry of an interrupted run.
   */
  public async rerun(
    runId: string,
    createdByUserId: string,
  ): Promise<AiOrderingEvalRunSummaryDto> {
    const run = await this.findRun(runId);

    return this.launch({
      storeId: run.storeId,
      goals: run.goals,
      turnBudget: run.turnBudget,
      pickMode: run.pickMode,
      models: run.models,
      rerunOfRunId: run.id,
      createdByUserId,
    });
  }

  public async listRuns(query: ListAiOrderingEvalRunsQuery): Promise<{
    runs: AiOrderingEvalRunSummaryDto[];
    total: number;
    page: number;
    pageSize: number;
  }> {
    const [runs, total] = await Promise.all([
      this.deps.runs.list({
        skip: (query.page - 1) * query.pageSize,
        limit: query.pageSize,
      }),
      this.deps.runs.count(),
    ]);
    return {
      runs: await this.toSummaries(runs),
      total,
      page: query.page,
      pageSize: query.pageSize,
    };
  }

  public async getRun(runId: string): Promise<AiOrderingEvalRunDetailDto> {
    const run = await this.findRun(runId);
    const [conversations, storeNames] = await Promise.all([
      this.deps.conversations.listByRun(run.id),
      this.storeNames([run]),
    ]);

    return toAiOrderingEvalRunDetailDto(
      run,
      {
        ...countConversations(conversations),
        storeName: storeNames.get(run.storeId),
      },
      conversations.map((conversation) => ({
        conversation,
        cartGrade: gradeFinalCart({ ...conversation, menu: run.menu }),
      })),
    );
  }

  public async getConversation(
    runId: string,
    conversationId: string,
  ): Promise<AiOrderingEvalConversationDetailDto> {
    const conversation = await this.deps.conversations.findById({
      runId,
      conversationId,
    });

    if (!conversation) {
      throw new NotFoundError(
        'Eval conversation not found',
        ERROR_CODES.AI_ORDERING_EVAL_CONVERSATION_NOT_FOUND,
      );
    }

    const { menu, models } = await this.findRun(runId);

    return toAiOrderingEvalConversationDetailDto(conversation, {
      runModels: models,
      cartGrade: gradeFinalCart({ ...conversation, menu }),
      expectedFinalCart: expectedFinalCart(conversation.goal, menu),
    });
  }

  /**
   * Stops a run. The conversation in progress ends as `cancelled` at its next
   * step; the ones not started yet become `cancelled` without running.
   */
  public async cancelRun(runId: string): Promise<AiOrderingEvalRunSummaryDto> {
    await this.findRun(runId);
    const now = this.deps.now();
    const cancelled = await this.deps.runs.update(
      runId,
      { status: 'cancelled', finishedAt: now },
      ACTIVE_STATUSES,
    );

    if (!cancelled) {
      throw new ConflictError(
        'The eval run has already stopped',
        ERROR_CODES.AI_ORDERING_EVAL_RUN_NOT_ACTIVE,
      );
    }

    this.active.get(runId)?.abort();
    await this.deps.conversations.setStatusByRun({
      runIds: [runId],
      from: 'pending',
      to: 'cancelled',
      at: now,
    });

    if (!this.active.has(runId)) {
      // No process is executing it, so nothing else will close the one that
      // was running.
      await this.deps.conversations.setStatusByRun({
        runIds: [runId],
        from: 'running',
        to: 'cancelled',
        at: now,
      });
    }

    const [summary] = await this.toSummaries([cancelled]);
    return summary!;
  }

  /**
   * Marks every run left pending or running as `interrupted`, with the
   * conversation that was running. Called once at startup: nothing else can
   * still be executing them. Conversations never started stay `pending`.
   *
   * Assumes one API process runs evaluations; a second instance starting
   * would interrupt the first one's runs.
   */
  public async interruptActive(): Promise<number> {
    const now = this.deps.now();
    const runIds = await this.deps.runs.interruptActive(now);

    if (runIds.length > 0) {
      await this.deps.conversations.setStatusByRun({
        runIds,
        from: 'running',
        to: 'interrupted',
        at: now,
      });
    }

    return runIds.length;
  }

  private async findRun(runId: string): Promise<AiOrderingEvalRunEntity> {
    const run = await this.deps.runs.findById(runId);

    if (!run) {
      throw new NotFoundError(
        'Eval run not found',
        ERROR_CODES.AI_ORDERING_EVAL_RUN_NOT_FOUND,
      );
    }

    return run;
  }

  /** Summaries with their counts and store names, one read each for all. */
  private async toSummaries(
    runs: AiOrderingEvalRunEntity[],
  ): Promise<AiOrderingEvalRunSummaryDto[]> {
    if (runs.length === 0) {
      return [];
    }

    const [counts, storeNames] = await Promise.all([
      this.deps.conversations.countByRun(runs.map((run) => run.id)),
      this.storeNames(runs),
    ]);

    return runs.map((run) =>
      toAiOrderingEvalRunSummaryDto(run, {
        counts: {
          ...emptyAiOrderingEvalStatusCounts(),
          ...counts.get(run.id)?.status,
        },
        stopReasonCounts: counts.get(run.id)?.stopReason ?? {},
        storeName: storeNames.get(run.storeId),
      }),
    );
  }

  /** By store id. A deleted store has no entry. */
  private async storeNames(
    runs: AiOrderingEvalRunEntity[],
  ): Promise<Map<string, LocalizedStringDto>> {
    const stores = await this.deps.stores.findByIds([
      ...new Set(runs.map((run) => run.storeId)),
    ]);

    return new Map(
      stores.map((store) => [store.id, store.profile.displayName]),
    );
  }

  private async launch(
    input: LaunchInput,
  ): Promise<AiOrderingEvalRunSummaryDto> {
    // Both checks come before anything is written: a run that cannot start is
    // refused, not stored as failed.
    const models = this.deps.evaluation.resolveModels(input.models);
    const snapshot = await this.deps.evaluation.loadStoreSnapshot(
      input.storeId,
    );

    const run = await this.deps.runs.create({
      id: this.deps.newId('eval-run'),
      organizationId: snapshot.store.organizationId,
      storeId: snapshot.store.id,
      status: 'pending',
      versionId: models.runtime.config.versionId,
      guestVersion: AI_ORDERING_EVAL_GUEST_VERSION,
      models: models.choices,
      ...(input.turnBudget !== undefined
        ? { turnBudget: input.turnBudget }
        : {}),
      pickMode: input.pickMode ?? 'alternate',
      goals: input.goals,
      menu: snapshot.menu,
      ...(input.rerunOfRunId ? { rerunOfRunId: input.rerunOfRunId } : {}),
      createdByUserId: input.createdByUserId,
    });

    await this.deps.conversations.createMany(
      input.goals.map((goal, index) => ({
        id: this.deps.newId('eval-conversation'),
        runId: run.id,
        index,
        goal,
      })),
    );

    const controller = new AbortController();
    this.active.set(run.id, controller);

    void this.execute(run, snapshot, models, controller.signal)
      .catch(async (error: unknown) => {
        logger.error(
          { err: error, runId: run.id },
          'AI ordering eval run failed',
        );
        const at = this.deps.now();

        // The conversation it was on goes down with it; the ones not started
        // stay `pending`, as after a restart, for a rerun to pick up.
        await Promise.all([
          this.deps.runs.update(
            run.id,
            { status: 'failed', error: errorText(error), finishedAt: at },
            ACTIVE_STATUSES,
          ),
          this.deps.conversations.setStatusByRun({
            runIds: [run.id],
            from: 'running',
            to: 'failed',
            at,
          }),
        ]).catch((writeError: unknown) => {
          logger.error(
            { err: writeError, runId: run.id },
            'AI ordering eval run could not be marked failed',
          );
        });
      })
      .finally(() => {
        this.active.delete(run.id);
      });

    return toAiOrderingEvalRunSummaryDto(run, {
      counts: {
        ...emptyAiOrderingEvalStatusCounts(),
        pending: input.goals.length,
      },
      stopReasonCounts: {},
      storeName: snapshot.store.profile.displayName,
    });
  }

  private async execute(
    run: AiOrderingEvalRunEntity,
    snapshot: AiOrderingEvalStoreSnapshot,
    models: AiOrderingEvalModels,
    signal: AbortSignal,
  ): Promise<void> {
    const started = await this.deps.runs.update(
      run.id,
      { status: 'running', startedAt: this.deps.now() },
      ['pending'],
    );

    if (!started) {
      return;
    }

    const conversations = await this.deps.conversations.listByRun(run.id);

    for (const conversation of conversations) {
      if (signal.aborted) {
        return;
      }

      await this.executeConversation(
        run,
        conversation,
        snapshot,
        models,
        signal,
      );
    }

    if (!signal.aborted) {
      await this.deps.runs.update(
        run.id,
        { status: 'finished', finishedAt: this.deps.now() },
        ['running'],
      );
    }
  }

  private async executeConversation(
    run: AiOrderingEvalRunEntity,
    conversation: AiOrderingEvalConversationSummary,
    snapshot: AiOrderingEvalStoreSnapshot,
    models: AiOrderingEvalModels,
    signal: AbortSignal,
  ): Promise<void> {
    const { conversations } = this.deps;

    // `false` when a cancel got to it first.
    if (!(await conversations.markRunning(conversation.id, this.deps.now()))) {
      return;
    }

    // Turns are written in order, one after another; the first failed write
    // is kept and fails the conversation once the runner returns.
    let writes = Promise.resolve();
    let writeError: unknown;
    // What the runner returned, kept for the failure path: a conversation that
    // fails after the runner returned still has its record to store.
    let assistant: AiOrderingEvalAssistant | undefined;
    let record: SimulatorConversationRecord | undefined;
    let preludesStored = false;

    try {
      assistant = this.deps.evaluation.createSimulatorAssistant({
        snapshot,
        runtime: models.runtime,
        locale: conversation.goal.locale,
      });
      const { assistant: assistantChoice, simulator: simulatorChoice } =
        models.choices;

      record = await this.deps.runConversation({
        goal: conversation.goal,
        simulatorModel: models.simulatorModel,
        assistant,
        options: {
          menu: snapshot.menu,
          ...(run.turnBudget !== undefined
            ? { turnBudget: run.turnBudget }
            : {}),
          ...(run.pickMode ? { pickMode: run.pickMode } : {}),
          models: {
            simulator: `${simulatorChoice.provider}/${simulatorChoice.model}`,
            assistant: `${assistantChoice.provider}/${assistantChoice.model}`,
          },
          signal,
          onTurn: (turn) => {
            writes = writes
              .then(() => conversations.appendTurn(conversation.id, turn))
              .catch((error: unknown) => {
                writeError ??= error;
              });
          },
        },
      });

      await writes;

      if (writeError !== undefined) {
        throw writeError;
      }

      // The runner caught a defect of its own: the record is kept, and the
      // conversation fails like any other that went wrong.
      if (record.stopReason === 'error') {
        throw new Error(record.stopDetail ?? 'The simulator runner failed');
      }

      preludesStored = true;
      const preludes = await this.storePreludes(run, assistant);

      await conversations.finish(conversation.id, {
        status: record.stopReason === 'cancelled' ? 'cancelled' : 'finished',
        ...this.toStored(run, conversation, record, preludes),
        finishedAt: this.deps.now(),
      });
    } catch (error) {
      await writes;
      logger.error(
        { err: error, runId: run.id, conversationId: conversation.id },
        'AI ordering eval conversation failed',
      );

      // Keep what was collected. A prelude that cannot be stored must not hide
      // the error that failed the conversation.
      // When the failed write was the preludes themselves, or finish() after
      // them, they are not read and written a second time. The partial trace
      // is then compacted against none: storing its full text is intended,
      // since it leaves no pointer to a prompt the run does not hold, and the
      // bloat warning deliberately stays silent (no preludes to match).
      const preludes =
        assistant && !preludesStored
          ? await this.storePreludes(run, assistant).catch(
              (preludeError: unknown) => {
                logger.error(
                  {
                    err: preludeError,
                    runId: run.id,
                    conversationId: conversation.id,
                  },
                  'AI ordering eval prompt preludes could not be stored',
                );
                return [];
              },
            )
          : [];
      const partial: AiOrderingEvalConversationPartial = record
        ? this.toStored(run, conversation, record, preludes)
        : { stopReason: 'error', stopDetail: errorText(error) };

      await conversations
        .fail(conversation.id, errorText(error), this.deps.now(), partial)
        .catch((failError: unknown) => {
          logger.error(
            { err: failError, runId: run.id, conversationId: conversation.id },
            'AI ordering eval conversation could not be marked failed',
          );
        });
    }
  }

  /** Stores the run's prompt preludes; they are what a stored trace points at. */
  private async storePreludes(
    run: AiOrderingEvalRunEntity,
    assistant: AiOrderingEvalAssistant,
  ): Promise<AiOrderingPromptPrelude[]> {
    const preludes = await assistant.readPromptPreludes();
    await this.deps.runs.addPromptPreludes(run.id, preludes);
    return preludes;
  }

  /** A runner record as stored, its trace compacted against the preludes. */
  private toStored(
    run: AiOrderingEvalRunEntity,
    conversation: AiOrderingEvalConversationSummary,
    record: SimulatorConversationRecord,
    preludes: AiOrderingPromptPrelude[],
  ): StoredConversationRecord {
    let trace: AiOrderingEvalTraceRun[] | undefined;

    if (record.trace) {
      const compacted = compactAiOrderingEvalTrace(record.trace, preludes);
      trace = compacted.trace;

      // A prompt format that no longer matches a prelude's text compacts
      // nothing, and every stored call silently carries the whole prompt.
      if (
        preludes.length > 0 &&
        compacted.calls > 0 &&
        compacted.replaced === 0
      ) {
        logger.warn(
          { runId: run.id, conversationId: conversation.id },
          'AI ordering eval trace compacted no messages against the prompt preludes',
        );
      }
    }

    return {
      models: record.models,
      brief: record.brief,
      turns: record.turns,
      invalidOutputs: record.invalidOutputs,
      assistantRuns: record.assistantRuns,
      stopReason: record.stopReason,
      ...(record.stopDetail !== undefined
        ? { stopDetail: record.stopDetail }
        : {}),
      finalOwnCart: record.finalOwnCart,
      usage: record.usage,
      ...(trace ? { trace } : {}),
      simulatorTrace: compactAiOrderingEvalGuestTrace(
        record.simulatorTrace,
        record.brief,
      ),
    };
  }
}

/** A requested goal as the simulator reads it: absent options stay absent. */
function toSimulatorGoal(goal: AiOrderingEvalGoal): SimulatorGoal {
  return {
    id: goal.id,
    source: goal.source,
    seed: goal.seed,
    locale: goal.locale,
    rules: goal.rules,
    knobs: goal.knobs,
    endType: goal.endType,
    steps: goal.steps.map((step) => ({
      text: step.text,
      kind: step.kind,
      ...(step.ruleName ? { ruleName: step.ruleName } : {}),
      ...(step.expectedCart
        ? {
            expectedCart: step.expectedCart.map((line) => ({
              productId: line.productId,
              quantity: line.quantity,
              ...(line.optionIds ? { optionIds: line.optionIds } : {}),
            })),
          }
        : {}),
    })),
    ...(goal.answers ? { answers: goal.answers } : {}),
    ...(goal.maxTurns !== undefined ? { maxTurns: goal.maxTurns } : {}),
  };
}

function countConversations(
  conversations: AiOrderingEvalConversationSummary[],
): {
  counts: AiOrderingEvalStatusCounts;
  stopReasonCounts: AiOrderingEvalStopReasonCounts;
} {
  const counts = emptyAiOrderingEvalStatusCounts();
  const stopReasonCounts: AiOrderingEvalStopReasonCounts = {};

  for (const { status, stopReason } of conversations) {
    counts[status] += 1;

    if (stopReason) {
      stopReasonCounts[stopReason] = (stopReasonCounts[stopReason] ?? 0) + 1;
    }
  }

  return { counts, stopReasonCounts };
}

export function createAiOrderingEvalRunService(
  overrides: Partial<AiOrderingEvalRunServiceDeps> = {},
): AiOrderingEvalRunService {
  return new AiOrderingEvalRunService({
    runs: aiOrderingEvalRunRepository,
    conversations: aiOrderingEvalConversationRepository,
    stores: storeRepository,
    evaluation: aiOrderingEvalService,
    runConversation: runSimulatedConversation,
    newId: (prefix) => `${prefix}-${randomUUID()}`,
    now: () => new Date(),
    ...overrides,
  });
}

export const aiOrderingEvalRunService = createAiOrderingEvalRunService();
