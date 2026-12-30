import { HumanMessage, SystemMessage } from '@langchain/core/messages';
import { AI_ORDERING_EVAL_NO_PRODUCT } from '@repo/shared';
import { env } from '@src/config/env';
import { toAiOrderingEvalRunGradingDto } from '@src/models/aiOrderingEval/gradeMapper';
import {
  AI_ORDERING_EVAL_GRADING_MODEL,
  createGradingModel,
} from '@src/modules/aiOrdering/evaluation/conversationGrading/model';
import { fitProblemToType } from '@src/modules/aiOrdering/evaluation/conversationGrading/problem';
import { AI_ORDERING_EVAL_PROBLEM_TYPES } from '@src/modules/aiOrdering/evaluation/conversationGrading/problemTypes';
import {
  buildGradingInput,
  buildGradingInstructions,
} from '@src/modules/aiOrdering/evaluation/conversationGrading/prompt';
import {
  gradingResponseSchema,
  parseGradingResponse,
} from '@src/modules/aiOrdering/evaluation/conversationGrading/response';
import { isAiOrderingEvalGradeable } from '@src/modules/aiOrdering/evaluation/grading';
import { extractText } from '@src/modules/aiOrdering/runtime/model';
import {
  aiOrderingEvalConversationRepository,
  aiOrderingEvalRunRepository,
} from '@src/repositories/aiOrderingEval/repository';
import { ERROR_CODES } from '@src/utils/errorCode.js';
import {
  BadRequestError,
  ConflictError,
  NotFoundError,
} from '@src/utils/errors';
import { logger } from '@src/utils/logger';

import type {
  AiOrderingEvalRunGradingDto,
  SaveAiOrderingEvalGradeRequest,
} from '@repo/shared';
import type {
  AiOrderingEvalConversationEntity,
  AiOrderingEvalProblem,
  AiOrderingEvalRunEntity,
  AiOrderingEvalRunGrading,
} from '@src/models/aiOrderingEval/model';
import type { AiOrderingTextModel } from '@src/modules/aiOrdering/runtime/model';
import type { AiOrderingTokenUsage } from '@src/modules/aiOrdering/runtime/tokenUsage';
import type {
  AiOrderingEvalConversationRepository,
  AiOrderingEvalRunRepository,
} from '@src/repositories/aiOrderingEval/repository';

export type AiOrderingEvalGradingServiceDeps = {
  runs: AiOrderingEvalRunRepository;
  conversations: AiOrderingEvalConversationRepository;
  /** `null` when the grading model's route is not configured. */
  createModel: (
    responseSchema: Record<string, unknown>,
  ) => AiOrderingTextModel | null;
  now: () => Date;
};

type Prompt = ReturnType<typeof buildGradingInstructions>;

const errorText = (error: unknown) =>
  error instanceof Error ? `${error.name}: ${error.message}` : String(error);

/**
 * Grading of an ended run's conversations by a model, one at a time in the
 * background of this API process, and the admin's changes to the results.
 */
export class AiOrderingEvalGradingService {
  constructor(private readonly deps: AiOrderingEvalGradingServiceDeps) {}

  public async startGrading(
    runId: string,
  ): Promise<AiOrderingEvalRunGradingDto> {
    const run = await this.findRun(runId);

    if (run.status === 'pending' || run.status === 'running') {
      throw new ConflictError(
        'The eval run has not ended',
        ERROR_CODES.AI_ORDERING_EVAL_RUN_NOT_ENDED,
      );
    }

    // The schema names the run's own product codes, so the prompt comes first.
    const prompt = buildGradingInstructions(
      run.menu,
      AI_ORDERING_EVAL_PROBLEM_TYPES,
    );
    const model = this.deps.createModel(
      gradingResponseSchema(AI_ORDERING_EVAL_PROBLEM_TYPES, [
        ...prompt.productIds.keys(),
      ]),
    );
    const { provider, model: modelName } = AI_ORDERING_EVAL_GRADING_MODEL;

    if (!model) {
      throw new BadRequestError(
        `The grading model has no configured route for ${provider}/${modelName}`,
        ERROR_CODES.AI_ORDERING_EVAL_MODEL_UNAVAILABLE,
      );
    }

    const conversations = await this.deps.conversations.listByRun(run.id);
    const gradeable = conversations.filter(isAiOrderingEvalGradeable);

    if (gradeable.length === 0) {
      throw new ConflictError(
        'The eval run has no conversation to grade',
        ERROR_CODES.AI_ORDERING_EVAL_CONVERSATION_NOT_GRADEABLE,
      );
    }

    const grading: AiOrderingEvalRunGrading = {
      status: 'running',
      model: { ...AI_ORDERING_EVAL_GRADING_MODEL },
      total: gradeable.length,
      done: 0,
      failed: 0,
      usage: {
        calls: 0,
        callsWithoutUsage: 0,
        inputTokens: 0,
        outputTokens: 0,
      },
      startedAt: this.deps.now(),
    };

    if (!(await this.deps.runs.startGrading(run.id, grading))) {
      throw new ConflictError(
        'The eval run is already being graded',
        ERROR_CODES.AI_ORDERING_EVAL_GRADING_ACTIVE,
      );
    }

    // A copy: what is returned is the pass as it started.
    const progress = structuredClone(grading);

    void this.execute(
      run,
      gradeable.map((conversation) => conversation.id),
      prompt,
      model,
      progress,
    ).catch(async (error: unknown) => {
      logger.error(
        { err: error, runId: run.id },
        'AI ordering eval grading failed',
      );
      await this.deps.runs
        .updateGrading(run.id, {
          ...progress,
          status: 'failed',
          finishedAt: this.deps.now(),
        })
        .catch((writeError: unknown) => {
          logger.error(
            { err: writeError, runId: run.id },
            'AI ordering eval grading could not be marked failed',
          );
        });
    });

    return toAiOrderingEvalRunGradingDto({ grading }, conversations);
  }

  /** The admin's whole result for one conversation. */
  public async saveAdminGrade(
    runId: string,
    conversationId: string,
    request: SaveAiOrderingEvalGradeRequest,
    userId: string,
  ): Promise<void> {
    const run = await this.findRun(runId);
    await this.findGradeable(runId, conversationId);

    await this.deps.conversations.saveAdminGrade(conversationId, {
      guestValid: request.guestValid,
      problems: toAdminProblems(request.problems, run),
      updatedByUserId: userId,
      updatedAt: this.deps.now(),
    });
  }

  /** Back to the model's result. */
  public async clearAdminGrade(
    runId: string,
    conversationId: string,
  ): Promise<void> {
    await this.findGradeable(runId, conversationId);
    await this.deps.conversations.saveAdminGrade(conversationId, null);
  }

  /**
   * Marks every grading left running as `interrupted`. Called once at startup,
   * as the runs' own are: nothing else can still be executing them.
   */
  public async interruptActive(): Promise<number> {
    return this.deps.runs.interruptGrading(this.deps.now());
  }

  private async execute(
    run: AiOrderingEvalRunEntity,
    conversationIds: string[],
    prompt: Prompt,
    model: AiOrderingTextModel,
    progress: AiOrderingEvalRunGrading,
  ): Promise<void> {
    for (const conversationId of conversationIds) {
      const conversation = await this.deps.conversations.findById({
        runId: run.id,
        conversationId,
      });

      if (!conversation) continue;

      try {
        await this.gradeConversation(
          run,
          conversation,
          prompt,
          model,
          progress,
        );
      } catch (error) {
        logger.warn(
          { err: error, runId: run.id, conversationId },
          'AI ordering eval conversation could not be graded',
        );
        progress.failed += 1;
        await this.deps.conversations.saveGradeFailure(conversationId, {
          error: errorText(error),
          at: this.deps.now(),
        });
      }

      progress.done += 1;

      if (!(await this.deps.runs.updateGrading(run.id, progress))) return;
    }

    await this.deps.runs.updateGrading(run.id, {
      ...progress,
      status: 'finished',
      finishedAt: this.deps.now(),
    });
  }

  private async gradeConversation(
    run: AiOrderingEvalRunEntity,
    conversation: AiOrderingEvalConversationEntity,
    prompt: Prompt,
    model: AiOrderingTextModel,
    progress: AiOrderingEvalRunGrading,
  ): Promise<void> {
    const input = buildGradingInput(conversation, run.menu);
    const messages = [new SystemMessage(prompt.text), new HumanMessage(input)];
    const answers: string[] = [];
    let usage: AiOrderingTokenUsage | undefined;
    const ask = async () => {
      progress.usage.calls += 1;
      const answer = await model.invoke(messages).catch((error: unknown) => {
        progress.usage.callsWithoutUsage += 1;
        throw error;
      });

      // Counted before the answer is read: a malformed one was still billed.
      if (answer.usage) {
        progress.usage.inputTokens += answer.usage.inputTokens;
        progress.usage.outputTokens += answer.usage.outputTokens;
        usage = {
          inputTokens: (usage?.inputTokens ?? 0) + answer.usage.inputTokens,
          outputTokens: (usage?.outputTokens ?? 0) + answer.usage.outputTokens,
        };
      } else {
        progress.usage.callsWithoutUsage += 1;
      }

      const text = extractText(answer.content);
      answers.push(text);

      return text;
    };
    const read = (text: string) =>
      parseGradingResponse(
        text,
        AI_ORDERING_EVAL_PROBLEM_TYPES,
        prompt.productIds,
        conversation.turns.at(-1)?.turnNumber ?? 0,
      );

    // An answer that cannot be read is asked for once more. A failed call is
    // not: the model library retries those itself.
    let result: ReturnType<typeof read>;

    try {
      const first = await ask();

      try {
        result = read(first);
      } catch (error) {
        logger.warn(
          { err: error, runId: run.id, conversationId: conversation.id },
          'AI ordering eval grading answer could not be read, asking again',
        );
        result = read(await ask());
      }
    } finally {
      await this.deps.conversations.saveGradingTranscript(conversation.id, {
        instructions: prompt.text,
        input,
        answers,
        at: this.deps.now(),
      });
    }

    await this.deps.conversations.saveModelGrade(
      conversation.id,
      {
        ...result,
        model: { ...progress.model },
        standard: structuredClone(AI_ORDERING_EVAL_PROBLEM_TYPES),
        ...(usage ? { usage } : {}),
        gradedAt: this.deps.now(),
      },
      conversation.grading?.latest,
    );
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

  private async findGradeable(
    runId: string,
    conversationId: string,
  ): Promise<void> {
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

    if (
      !isAiOrderingEvalGradeable({
        ...conversation,
        turnCount: conversation.turns.length,
      })
    ) {
      throw new ConflictError(
        'The conversation did not finish, so it is not graded',
        ERROR_CODES.AI_ORDERING_EVAL_CONVERSATION_NOT_GRADEABLE,
      );
    }
  }
}

/** The admin's problems, each with what its type needs and nothing else. */
function toAdminProblems(
  problems: SaveAiOrderingEvalGradeRequest['problems'],
  run: AiOrderingEvalRunEntity,
): AiOrderingEvalProblem[] {
  const products = new Set(
    run.menu.groups.flatMap((group) =>
      group.products.map((product) => product.id),
    ),
  );
  // The admin may leave the product out: the problem is about no one product.
  const toProductSubject = (subject: string) => {
    if (!subject || subject === AI_ORDERING_EVAL_NO_PRODUCT) {
      return AI_ORDERING_EVAL_NO_PRODUCT;
    }

    return products.has(subject) ? subject : undefined;
  };
  const refuse = (message: string): never => {
    throw new BadRequestError(
      message,
      ERROR_CODES.AI_ORDERING_EVAL_GRADE_INVALID,
    );
  };

  return problems.map((problem) =>
    fitProblemToType(problem, AI_ORDERING_EVAL_PROBLEM_TYPES, {
      toProductSubject,
      refuse,
    }),
  );
}

export function createAiOrderingEvalGradingService(
  overrides: Partial<AiOrderingEvalGradingServiceDeps> = {},
): AiOrderingEvalGradingService {
  return new AiOrderingEvalGradingService({
    runs: aiOrderingEvalRunRepository,
    conversations: aiOrderingEvalConversationRepository,
    createModel: (responseSchema) => createGradingModel(env, responseSchema),
    now: () => new Date(),
    ...overrides,
  });
}

export const aiOrderingEvalGradingService =
  createAiOrderingEvalGradingService();
