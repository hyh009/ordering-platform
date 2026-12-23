import {
  aiOrderingEvalConversationParamsSchema,
  aiOrderingEvalRunParamsSchema,
  listAiOrderingEvalRunsQuerySchema,
  startAiOrderingEvalRunRequestSchema,
} from '@repo/shared';
import { requireAuth, requireSuperAdmin } from '@src/middlewares/auth';
import { validate } from '@src/middlewares/validate';
import { aiOrderingEvalRunService } from '@src/services/aiOrderingEvalRun.service';
import { Router } from 'express';

import type {
  AiOrderingEvalConversationParams,
  AiOrderingEvalRunParams,
  CancelAiOrderingEvalRunSuccessResponse,
  GetAiOrderingEvalConversationSuccessResponse,
  GetAiOrderingEvalRunSuccessResponse,
  ListAiOrderingEvalRunsSuccessResponse,
  StartAiOrderingEvalRunRequest,
  StartAiOrderingEvalRunSuccessResponse,
} from '@repo/shared';

/**
 * Simulated-guest evaluation runs, for the platform only.
 *
 * Every read here carries prompts and tool calls, which are the platform's
 * text, so every route requires `isSuperAdmin`. A merchant-facing read, when
 * one exists, gets its own route that leaves the trace out.
 */
const router = Router();

router.use(requireAuth, requireSuperAdmin());

/**
 * @openapi
 * /api/v1/admin/ai-ordering/eval-runs:
 *   post:
 *     tags:
 *       - Admin / AI Ordering
 *     summary: Start an evaluation run against a store
 *     description: >-
 *       Reads the store's menu once, stores the run with every goal as a
 *       pending conversation, and answers before any conversation runs. The
 *       conversations then run one at a time in the background. `models`
 *       names a provider route and model for the assistant or the simulated
 *       guest; either one left out uses the server's configured route.
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [storeId, goals]
 *             properties:
 *               storeId:
 *                 type: string
 *               goals:
 *                 type: array
 *                 minItems: 1
 *                 maxItems: 100
 *                 description: >-
 *                   Simulator goals: id, source, seed, locale, rules, knobs,
 *                   endType, steps, and optionally answers and maxTurns.
 *                 items:
 *                   type: object
 *               turnBudget:
 *                 type: integer
 *                 minimum: 1
 *                 maximum: 100
 *               models:
 *                 type: object
 *                 properties:
 *                   assistant:
 *                     type: object
 *                     properties:
 *                       provider: { type: string, example: gemini }
 *                       model: { type: string }
 *                   simulator:
 *                     type: object
 *                     properties:
 *                       provider: { type: string, example: gemini }
 *                       model: { type: string }
 *     responses:
 *       202:
 *         description: The run, accepted and pending
 *       400:
 *         description: >-
 *           `VALIDATION_ERROR` for invalid goals, or
 *           `AI_ORDERING_EVAL_MODEL_UNAVAILABLE` for a model with no configured
 *           route
 *       403:
 *         description: Not a platform super admin
 *       404:
 *         description: "`STORE_NOT_FOUND`"
 */
router.post<
  Record<string, never>,
  StartAiOrderingEvalRunSuccessResponse,
  StartAiOrderingEvalRunRequest
>('/', validate(startAiOrderingEvalRunRequestSchema), async (req, res) => {
  const run = await aiOrderingEvalRunService.startRun(req.body, req.user!.id);

  res.status(202).json({ status: 'success', data: { run } });
});

/**
 * @openapi
 * /api/v1/admin/ai-ordering/eval-runs:
 *   get:
 *     tags:
 *       - Admin / AI Ordering
 *     summary: List evaluation runs, newest first
 *     description: >-
 *       Each run carries its conversations counted by status, read when the
 *       list is.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: page
 *         schema:
 *           type: integer
 *           minimum: 1
 *           default: 1
 *       - in: query
 *         name: pageSize
 *         schema:
 *           type: integer
 *           minimum: 1
 *           maximum: 100
 *           default: 20
 *     responses:
 *       200:
 *         description: A page of runs
 *       403:
 *         description: Not a platform super admin
 */
router.get<Record<string, never>, ListAiOrderingEvalRunsSuccessResponse>(
  '/',
  async (req, res) => {
    const query = listAiOrderingEvalRunsQuerySchema.parse(req.query);
    const result = await aiOrderingEvalRunService.listRuns(query);

    res.json({ status: 'success', data: result });
  },
);

/**
 * @openapi
 * /api/v1/admin/ai-ordering/eval-runs/{runId}:
 *   get:
 *     tags:
 *       - Admin / AI Ordering
 *     summary: Read one evaluation run
 *     description: >-
 *       The goals, the menu as read at start, the prompt preludes the
 *       assistant's calls opened with, and every conversation's summary in
 *       goal order.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: runId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: The run
 *       403:
 *         description: Not a platform super admin
 *       404:
 *         description: "`AI_ORDERING_EVAL_RUN_NOT_FOUND`"
 */
router.get<AiOrderingEvalRunParams, GetAiOrderingEvalRunSuccessResponse>(
  '/:runId',
  validate(aiOrderingEvalRunParamsSchema, 'params'),
  async (req, res) => {
    const run = await aiOrderingEvalRunService.getRun(req.params.runId);

    res.json({ status: 'success', data: { run } });
  },
);

/**
 * @openapi
 * /api/v1/admin/ai-ordering/eval-runs/{runId}/cancel:
 *   post:
 *     tags:
 *       - Admin / AI Ordering
 *     summary: Cancel an evaluation run
 *     description: >-
 *       The conversation in progress stops at its next step and the ones not
 *       started yet are never run; both end as `cancelled`.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: runId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: The cancelled run
 *       403:
 *         description: Not a platform super admin
 *       404:
 *         description: "`AI_ORDERING_EVAL_RUN_NOT_FOUND`"
 *       409:
 *         description: "`AI_ORDERING_EVAL_RUN_NOT_ACTIVE`: the run has already stopped"
 */
router.post<AiOrderingEvalRunParams, CancelAiOrderingEvalRunSuccessResponse>(
  '/:runId/cancel',
  validate(aiOrderingEvalRunParamsSchema, 'params'),
  async (req, res) => {
    const run = await aiOrderingEvalRunService.cancelRun(req.params.runId);

    res.json({ status: 'success', data: { run } });
  },
);

/**
 * @openapi
 * /api/v1/admin/ai-ordering/eval-runs/{runId}/rerun:
 *   post:
 *     tags:
 *       - Admin / AI Ordering
 *     summary: Run an evaluation run's goals again, as a new run
 *     description: >-
 *       Same goals, model choices and turn budget, on the store's menu as it
 *       is now. The new run names the old one in `rerunOfRunId`. Works on a run
 *       in any status, an interrupted one included.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: runId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       202:
 *         description: The new run, accepted and pending
 *       400:
 *         description: "`AI_ORDERING_EVAL_MODEL_UNAVAILABLE`"
 *       403:
 *         description: Not a platform super admin
 *       404:
 *         description: "`AI_ORDERING_EVAL_RUN_NOT_FOUND`, or `STORE_NOT_FOUND` when its store is gone"
 */
router.post<AiOrderingEvalRunParams, StartAiOrderingEvalRunSuccessResponse>(
  '/:runId/rerun',
  validate(aiOrderingEvalRunParamsSchema, 'params'),
  async (req, res) => {
    const run = await aiOrderingEvalRunService.rerun(
      req.params.runId,
      req.user!.id,
    );

    res.status(202).json({ status: 'success', data: { run } });
  },
);

/**
 * @openapi
 * /api/v1/admin/ai-ordering/eval-runs/{runId}/conversations/{conversationId}:
 *   get:
 *     tags:
 *       - Admin / AI Ordering
 *     summary: Read one simulated conversation, trace included
 *     description: >-
 *       The goal, every turn, the final cart, and `trace`: each assistant model
 *       call with its prompt and tool calls. A trace message that repeats a
 *       prompt prelude carries `prelude` instead of its text; the text is in
 *       the run's `promptPreludes` under that hash. Turns appear as they
 *       finish, so a running conversation can be read.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: runId
 *         required: true
 *         schema:
 *           type: string
 *       - in: path
 *         name: conversationId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: The conversation
 *       403:
 *         description: Not a platform super admin
 *       404:
 *         description: "`AI_ORDERING_EVAL_CONVERSATION_NOT_FOUND`"
 */
router.get<
  AiOrderingEvalConversationParams,
  GetAiOrderingEvalConversationSuccessResponse
>(
  '/:runId/conversations/:conversationId',
  validate(aiOrderingEvalConversationParamsSchema, 'params'),
  async (req, res) => {
    const conversation = await aiOrderingEvalRunService.getConversation(
      req.params.runId,
      req.params.conversationId,
    );

    res.json({ status: 'success', data: { conversation } });
  },
);

export default router;
