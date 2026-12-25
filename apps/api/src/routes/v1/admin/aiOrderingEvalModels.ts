import { requireAuth, requireSuperAdmin } from '@src/middlewares/auth';
import { aiOrderingEvalService } from '@src/services/aiOrderingEval.service';
import { Router } from 'express';

import type { ListAiOrderingEvalModelsSuccessResponse } from '@repo/shared';

/** The models an evaluation run can be started with, for the platform only. */
const router = Router();

router.use(requireAuth, requireSuperAdmin());

/**
 * @openapi
 * /v1/admin/ai-ordering/eval-models:
 *   get:
 *     tags:
 *       - Admin / AI Ordering
 *     summary: List the models an evaluation run can be started with
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: >
 *           `models` are those whose provider route is configured. `defaults`
 *           are what runs when the start request names neither side; a request
 *           naming only the assistant has the guest follow that assistant,
 *           unless the guest has its own route set. The assistant default is
 *           null when the server cannot start a run.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               required: [status, data]
 *               properties:
 *                 status:
 *                   type: string
 *                   example: success
 *                 data:
 *                   type: object
 *                   required: [models, defaults]
 *                   properties:
 *                     models:
 *                       type: array
 *                       items:
 *                         $ref: '#/components/schemas/AiOrderingEvalModelChoice'
 *                     defaults:
 *                       type: object
 *                       required: [assistant, simulator]
 *                       properties:
 *                         assistant:
 *                           nullable: true
 *                           allOf:
 *                             - $ref: '#/components/schemas/AiOrderingEvalModelChoice'
 *                         simulator:
 *                           nullable: true
 *                           allOf:
 *                             - $ref: '#/components/schemas/AiOrderingEvalModelChoice'
 *       401:
 *         $ref: '#/components/responses/AdminUnauthorized'
 *       403:
 *         $ref: '#/components/responses/AdminForbidden'
 */
router.get<Record<string, never>, ListAiOrderingEvalModelsSuccessResponse>(
  '/',
  (_req, res) => {
    res.json({ status: 'success', data: aiOrderingEvalService.listModels() });
  },
);

export default router;
