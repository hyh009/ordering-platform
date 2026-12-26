import { generateAiOrderingEvalGoalsRequestSchema } from '@repo/shared';
import { requireAuth, requireSuperAdmin } from '@src/middlewares/auth';
import { validate } from '@src/middlewares/validate';
import { aiOrderingEvalService } from '@src/services/aiOrderingEval.service';
import { Router } from 'express';

import type {
  GenerateAiOrderingEvalGoalsRequest,
  GenerateAiOrderingEvalGoalsSuccessResponse,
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
 *       required: [sampled, skipped, rules, stylePairs, defaultStyles, sizes, cappedByMenu, quantities, optionPairs, neverPicked, unorderable]
 *       properties:
 *         sampled:
 *           type: integer
 *           description: Goals drawn.
 *         skipped:
 *           type: integer
 *           description: Goals the menu could not fill.
 *         rules:
 *           type: array
 *           description: Every selected rule, those in no goal included.
 *           items:
 *             type: object
 *             required: [id, name, count]
 *             properties:
 *               id:
 *                 type: string
 *               name:
 *                 type: string
 *               count:
 *                 type: integer
 *               reason:
 *                 type: string
 *                 description: Only when count is 0.
 *                 enum: [sold_out_not_included, nothing_sold_out, menu_too_small, no_changeable_option, not_enough_goals, dropped]
 *         stylePairs:
 *           type: array
 *           description: Tested rules seen with a value of a selected style.
 *           items:
 *             type: object
 *             required: [ruleId, style, value, count]
 *             properties:
 *               ruleId:
 *                 type: string
 *               style:
 *                 type: string
 *                 enum: [delivery, naming, tone, options]
 *               value:
 *                 type: string
 *               count:
 *                 type: integer
 *         defaultStyles:
 *           type: array
 *           description: Styles with no rule selected whose default some goal used.
 *           items:
 *             type: string
 *             enum: [delivery, naming, tone, options]
 *         sizes:
 *           type: object
 *           description: Goals by the number of different products on their list.
 *           additionalProperties:
 *             type: integer
 *         cappedByMenu:
 *           type: integer
 *           description: Goals that asked for more products than the menu offers.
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
 *       Tests the rules of the chosen groups on the store's menu, spread evenly
 *       over the goals, with a new seed on every call. Order size rules are
 *       spread evenly too; with none, an order holds 1 or 2 products. No model
 *       is called and nothing is stored. The goals can be sent as they are to
 *       start an eval run. A menu that yields no goals gives an empty list.
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [storeId]
 *             properties:
 *               storeId:
 *                 type: string
 *               includeSoldOut:
 *                 type: boolean
 *                 default: true
 *                 description: >
 *                   Whether a sold-out rule may be drawn. Off, or with nothing
 *                   sold out, coverage says why the rule has no goal.
 *               groupIds:
 *                 type: array
 *                 maxItems: 50
 *                 uniqueItems: true
 *                 items:
 *                   type: string
 *                 description: >
 *                   Groups to test. Left out, every built-in group; empty,
 *                   plain orders in the default style.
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
 *                     menu:
 *                       $ref: '#/components/schemas/AiOrderingEvalMenu'
 *       400:
 *         description: >
 *           `VALIDATION_ERROR`: invalid body;
 *           `AI_ORDERING_EVAL_GROUP_OTHER_STORE`: a group of another store
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *             examples:
 *               otherStoreGroup:
 *                 value:
 *                   status: error
 *                   statusCode: 400
 *                   code: AI_ORDERING_EVAL_GROUP_OTHER_STORE
 *                   message: The group Drinks belongs to another store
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
 *         description: >
 *           `STORE_NOT_FOUND`: no such store, or the store is not active;
 *           `AI_ORDERING_EVAL_GROUP_NOT_FOUND`: no such group
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *             examples:
 *               groupNotFound:
 *                 value:
 *                   status: error
 *                   statusCode: 404
 *                   code: AI_ORDERING_EVAL_GROUP_NOT_FOUND
 *                   message: Group not found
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

export default router;
