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
  buildAssistantGradingInput,
  buildAssistantGradingInstructions,
  buildGuestGradingInput,
  buildGuestGradingInstructions,
} from '@src/modules/aiOrdering/evaluation/conversationGrading/prompt';
import {
  assistantResponseSchema,
  guestResponseSchema,
  parseAssistantResponse,
  parseGuestResponse,
} from '@src/modules/aiOrdering/evaluation/conversationGrading/response';
import { isAiOrderingEvalGradeable } from '@src/modules/aiOrdering/evaluation/grading';
import { AI_ORDERING_EVAL_GRADER_VERSION } from '@src/modules/aiOrdering/evaluation/versions';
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
  AiOrderingEvalGraderTranscript,
  AiOrderingEvalKeptAssistant,
  AiOrderingEvalKeptGuest,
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

/** Each grader's model and what every conversation of the run shares. */
type Graders = {
  guest: { model: AiOrderingTextModel; instructions: string };
  assistant: {
    model: AiOrderingTextModel;
    instructions: string;
    productIds: Map<string, string>;
  };
};

/** The calls one grader made for one conversation. */
type GraderUsage = { calls: number; usage?: AiOrderingTokenUsage };

type AiOrderingEvalKeptResult =
  | AiOrderingEvalKeptGuest
  | AiOrderingEvalKeptAssistant;

const addUsage = (
  first: AiOrderingTokenUsage | undefined,
  second: AiOrderingTokenUsage | undefined,
): AiOrderingTokenUsage | undefined =>
  first && second
    ? {
        inputTokens: first.inputTokens + second.inputTokens,
        outputTokens: first.outputTokens + second.outputTokens,
      }
    : (first ?? second);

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
    const prompt = buildAssistantGradingInstructions(
      run.menu,
      AI_ORDERING_EVAL_PROBLEM_TYPES,
    );
    const guestModel = this.deps.createModel(guestResponseSchema());
    const assistantModel = this.deps.createModel(
      assistantResponseSchema(AI_ORDERING_EVAL_PROBLEM_TYPES, [
        ...prompt.productIds.keys(),
      ]),
    );
    const { provider, model: modelName } = AI_ORDERING_EVAL_GRADING_MODEL;

    if (!guestModel || !assistantModel) {
      throw new BadRequestError(
        `The grading model has no configured route for ${provider}/${modelName}`,
        ERROR_CODES.AI_ORDERING_EVAL_MODEL_UNAVAILABLE,
      );
    }

    const graders: Graders = {
      guest: {
        model: guestModel,
        instructions: buildGuestGradingInstructions(),
      },
      assistant: {
        model: assistantModel,
        instructions: prompt.text,
        productIds: prompt.productIds,
      },
    };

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
      graders,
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
      ...(request.guestValid === undefined
        ? {}
        : { guestValid: request.guestValid }),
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
    graders: Graders,
    progress: AiOrderingEvalRunGrading,
  ): Promise<void> {
    for (const conversationId of conversationIds) {
      const conversation = await this.deps.conversations.findById({
        runId: run.id,
        conversationId,
      });

      if (!conversation) continue;

      try {
        await this.gradeConversation(run, conversation, graders, progress);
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

  /**
   * The guest's grader, then the assistant's, whatever came of the first. When
   * one of the two does not succeed, the other's result is kept, so the next
   * attempt does not ask it again.
   */
  private async gradeConversation(
    run: AiOrderingEvalRunEntity,
    conversation: AiOrderingEvalConversationEntity,
    { guest, assistant }: Graders,
    progress: AiOrderingEvalRunGrading,
  ): Promise<void> {
    const context = { runId: run.id, conversationId: conversation.id };
    const guestSent: AiOrderingEvalGraderTranscript = {
      instructions: guest.instructions,
      input: buildGuestGradingInput(conversation, run.menu),
      answers: [],
    };
    let assistantSent: AiOrderingEvalGraderTranscript | undefined;
    const keptGuest = reusable(
      conversation.gradingKeptGuest,
      guestSent,
      progress.model,
    );
    let keptAssistant: AiOrderingEvalKeptAssistant | undefined;
    let guestUsage: GraderUsage = { calls: 0 };
    let assistantUsage: GraderUsage = { calls: 0 };
    let verdict: ReturnType<typeof parseGuestResponse> | undefined;
    let problems: AiOrderingEvalProblem[];

    try {
      if (keptGuest) {
        guestSent.answers = [...keptGuest.answers];
        guestUsage = usedBy(keptGuest);
        verdict = {
          guestValid: keptGuest.guestValid,
          guestIssues: keptGuest.guestIssues ?? [],
        };
      } else {
        try {
          verdict = await this.ask(
            guest.model,
            guestSent,
            (text) => parseGuestResponse(text, conversation.goal),
            progress,
            guestUsage,
            context,
          );
        } catch (error) {
          logger.warn(
            { err: error, ...context },
            'AI ordering eval guest could not be graded',
          );
        }

        if (verdict) {
          await this.deps.conversations.saveKeptGuest(conversation.id, {
            ...guestSent,
            ...guestUsage,
            ...verdict,
            model: { ...progress.model },
            graderVersion: AI_ORDERING_EVAL_GRADER_VERSION,
          });
        }
      }

      assistantSent = {
        instructions: assistant.instructions,
        input: buildAssistantGradingInput(conversation, run.menu),
        answers: [],
      };
      keptAssistant = reusable(
        conversation.gradingKeptAssistant,
        assistantSent,
        progress.model,
      );

      if (keptAssistant) {
        assistantSent.answers = [...keptAssistant.answers];
        assistantUsage = usedBy(keptAssistant);
        problems = keptAssistant.problems;
      } else {
        problems = await this.ask(
          assistant.model,
          assistantSent,
          (text) =>
            parseAssistantResponse(
              text,
              AI_ORDERING_EVAL_PROBLEM_TYPES,
              assistant.productIds,
              conversation.turns.at(-1)?.turnNumber ?? 0,
            ),
          progress,
          assistantUsage,
          context,
        );
      }
    } finally {
      await this.deps.conversations.saveGradingTranscript(conversation.id, {
        guest: guestSent,
        ...(assistantSent ? { assistant: assistantSent } : {}),
        at: this.deps.now(),
      });
    }

    const usage = addUsage(guestUsage.usage, assistantUsage.usage);

    await this.deps.conversations.saveModelGrade(
      conversation.id,
      {
        ...verdict,
        problems,
        model: { ...progress.model },
        standard: structuredClone(AI_ORDERING_EVAL_PROBLEM_TYPES),
        calls: guestUsage.calls + assistantUsage.calls,
        splitGraders: true,
        graderVersion: AI_ORDERING_EVAL_GRADER_VERSION,
        ...(usage ? { usage } : {}),
        gradedAt: this.deps.now(),
      },
      // Completing a result with its guest does not make a new one.
      keptAssistant
        ? conversation.grading?.previous
        : conversation.grading?.latest,
    );

    if (!verdict) {
      await this.deps.conversations.saveKeptAssistant(conversation.id, {
        ...assistantSent,
        ...assistantUsage,
        problems,
        model: { ...progress.model },
        graderVersion: AI_ORDERING_EVAL_GRADER_VERSION,
      });
    }
  }

  /**
   * One grader's answer. An answer that cannot be read is asked for once more.
   * A failed call is not: the model library retries those itself. Adds to
   * `sent`, `progress` and `used` as it goes, so a failure keeps them.
   */
  private async ask<Result>(
    model: AiOrderingTextModel,
    sent: AiOrderingEvalGraderTranscript,
    read: (text: string) => Result,
    progress: AiOrderingEvalRunGrading,
    used: GraderUsage,
    context: { runId: string; conversationId: string },
  ): Promise<Result> {
    const messages = [
      new SystemMessage(sent.instructions),
      new HumanMessage(sent.input),
    ];
    const call = async () => {
      progress.usage.calls += 1;
      used.calls += 1;
      const answer = await model.invoke(messages).catch((error: unknown) => {
        progress.usage.callsWithoutUsage += 1;
        throw error;
      });

      // Counted before the answer is read: a malformed one was still billed.
      if (answer.usage) {
        progress.usage.inputTokens += answer.usage.inputTokens;
        progress.usage.outputTokens += answer.usage.outputTokens;
        used.usage = addUsage(used.usage, answer.usage)!;
      } else {
        progress.usage.callsWithoutUsage += 1;
      }

      const text = extractText(answer.content);
      sent.answers.push(text);

      return text;
    };
    const first = await call();

    try {
      return read(first);
    } catch (error) {
      logger.warn(
        { err: error, ...context },
        'AI ordering eval grading answer could not be read, asking again',
      );
      return read(await call());
    }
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

/** A kept result, if it answers what would be asked now. */
function reusable<Kept extends AiOrderingEvalKeptResult>(
  kept: Kept | undefined,
  sent: AiOrderingEvalGraderTranscript,
  model: AiOrderingEvalRunGrading['model'],
): Kept | undefined {
  return kept &&
    kept.graderVersion === AI_ORDERING_EVAL_GRADER_VERSION &&
    kept.model.provider === model.provider &&
    kept.model.model === model.model &&
    kept.instructions === sent.instructions &&
    kept.input === sent.input
    ? kept
    : undefined;
}

/** The calls that made a kept result. */
const usedBy = ({ calls, usage }: AiOrderingEvalKeptResult): GraderUsage => ({
  calls,
  ...(usage ? { usage } : {}),
});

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
