import {
  aiOrderingEvalGoalStoreParamsSchema,
  generateAiOrderingEvalGoalsRequestSchema,
} from '@repo/shared';
import { requireAuth, requireSuperAdmin } from '@src/middlewares/auth';
import { validate } from '@src/middlewares/validate';
import { aiOrderingEvalService } from '@src/services/aiOrderingEval.service';
import { Router } from 'express';

import type {
  AiOrderingEvalGoalStoreParams,
  GenerateAiOrderingEvalGoalsRequest,
  GenerateAiOrderingEvalGoalsSuccessResponse,
  GetAiOrderingEvalGoalStoreSuccessResponse,
} from '@repo/shared';

/**
 * Drawing the goals of a simulated-guest evaluation run, for the platform only.
 * Starting the run with them is `eval-runs`.
 */
const router = Router();

router.use(requireAuth, requireSuperAdmin());

/**
 * @openapi
 * components:
 *   schemas:
 *     AiOrderingEvalGoalCoverage:
 *       type: object
 *       required: [sampled, skipped, rules, sizes, cappedByMenu, quantities, optionPairs, neverPicked, unorderable]
 *       properties:
 *         sampled:
 *           type: integer
 *           description: Goals drawn.
 *         skipped:
 *           type: integer
 *           description: Goals the menu could not fill.
 *         rules:
 *           type: object
 *           additionalProperties:
 *             type: integer
 *         sizes:
 *           type: object
 *           additionalProperties:
 *             type: integer
 *         cappedByMenu:
 *           type: integer
 *         quantities:
 *           type: object
 *           additionalProperties:
 *             type: integer
 *         optionPairs:
 *           type: array
 *           items:
 *             type: object
 *             required: [choice, said, count, onMenu]
 *             properties:
 *               choice:
 *                 type: string
 *               said:
 *                 type: string
 *                 enum: [say_all, wait_to_be_asked]
 *               count:
 *                 type: integer
 *               onMenu:
 *                 type: boolean
 *         neverPicked:
 *           type: array
 *           items:
 *             $ref: '#/components/schemas/AiOrderingEvalGoalProduct'
 *         unorderable:
 *           type: array
 *           items:
 *             $ref: '#/components/schemas/AiOrderingEvalGoalProduct'
 *     AiOrderingEvalGoalProduct:
 *       type: object
 *       required: [id, name]
 *       properties:
 *         id:
 *           type: string
 *         name:
 *           type: string
 */

/**
 * @openapi
 * /v1/admin/ai-ordering/eval-goals:
 *   post:
 *     tags:
 *       - Admin / AI Ordering
 *     summary: Draw a batch of simulated-guest goals for a store
 *     description: >
 *       Draws from the shipped small or large orders template and the store's
 *       menu, with a new seed on every call. No model is called and nothing is
 *       stored. The goals can be sent as they are to start an eval run. A menu
 *       that yields no goals gives an empty list.
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [storeId, template]
 *             properties:
 *               storeId:
 *                 type: string
 *               template:
 *                 type: string
 *                 enum: [small_orders, large_orders]
 *               includeSoldOut:
 *                 type: boolean
 *                 default: true
 *                 description: >
 *                   Draw sold-out goals at the template's weight. Ignored when
 *                   the store has nothing sold out.
 *               count:
 *                 type: integer
 *                 minimum: 1
 *                 maximum: 100
 *                 default: 20
 *     responses:
 *       200:
 *         description: The goals and what they cover
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 status:
 *                   type: string
 *                   example: success
 *                 data:
 *                   type: object
 *                   properties:
 *                     goals:
 *                       type: array
 *                       items:
 *                         $ref: '#/components/schemas/AiOrderingEvalGoal'
 *                     coverage:
 *                       $ref: '#/components/schemas/AiOrderingEvalGoalCoverage'
 *       400:
 *         description: "`VALIDATION_ERROR`: invalid body"
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ValidationErrorResponse'
 *             examples:
 *               validationError:
 *                 value:
 *                   status: error
 *                   statusCode: 400
 *                   code: VALIDATION_ERROR
 *                   message: Invalid request body
 *                   details:
 *                     - path: count
 *                       message: "Too big: expected number to be <=100"
 *       401:
 *         $ref: '#/components/responses/AdminUnauthorized'
 *       403:
 *         $ref: '#/components/responses/AdminForbidden'
 *       404:
 *         description: "`STORE_NOT_FOUND`: no such store, or the store is not active"
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *             examples:
 *               storeNotFound:
 *                 value:
 *                   status: error
 *                   statusCode: 404
 *                   code: STORE_NOT_FOUND
 *                   message: Store not found
 */
router.post<
  Record<string, never>,
  GenerateAiOrderingEvalGoalsSuccessResponse,
  GenerateAiOrderingEvalGoalsRequest
>('/', validate(generateAiOrderingEvalGoalsRequestSchema), async (req, res) => {
  const data = await aiOrderingEvalService.generateStoreGoals(req.body);

  res.json({ status: 'success', data });
});

/**
 * @openapi
 * /v1/admin/ai-ordering/eval-goals/stores/{storeId}/sold-out:
 *   get:
 *     tags:
 *       - Admin / AI Ordering
 *     summary: Read whether a store has anything sold out
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: storeId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Whether sold-out goals can be drawn for the store
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 status:
 *                   type: string
 *                   example: success
 *                 data:
 *                   type: object
 *                   required: [hasSoldOut]
 *                   properties:
 *                     hasSoldOut:
 *                       type: boolean
 *       400:
 *         description: "`VALIDATION_ERROR`: invalid `storeId`"
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ValidationErrorResponse'
 *             examples:
 *               validationError:
 *                 value:
 *                   status: error
 *                   statusCode: 400
 *                   code: VALIDATION_ERROR
 *                   message: Invalid request body
 *                   details:
 *                     - path: storeId
 *                       message: "Too big: expected string to have <=120 characters"
 *       401:
 *         $ref: '#/components/responses/AdminUnauthorized'
 *       403:
 *         $ref: '#/components/responses/AdminForbidden'
 *       404:
 *         description: "`STORE_NOT_FOUND`: no such store, or the store is not active"
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *             examples:
 *               storeNotFound:
 *                 value:
 *                   status: error
 *                   statusCode: 404
 *                   code: STORE_NOT_FOUND
 *                   message: Store not found
 */
router.get<
  AiOrderingEvalGoalStoreParams,
  GetAiOrderingEvalGoalStoreSuccessResponse
>(
  '/stores/:storeId/sold-out',
  validate(aiOrderingEvalGoalStoreParamsSchema, 'params'),
  async (req, res) => {
    const data = await aiOrderingEvalService.readStoreSoldOut(
      req.params.storeId,
    );

    res.json({ status: 'success', data });
  },
);

export default router;
