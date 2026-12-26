import {
  aiOrderingEvalRuleParamsSchema,
  saveAiOrderingEvalRuleRequestSchema,
} from '@repo/shared';
import { requireAuth, requireSuperAdmin } from '@src/middlewares/auth';
import { validate } from '@src/middlewares/validate';
import { aiOrderingEvalRuleService } from '@src/services/aiOrderingEvalRule.service';
import { Router } from 'express';

import type {
  AiOrderingEvalRuleParams,
  DeleteAiOrderingEvalRuleSuccessResponse,
  ListAiOrderingEvalRulesSuccessResponse,
  SaveAiOrderingEvalRuleRequest,
  SaveAiOrderingEvalRuleSuccessResponse,
} from '@repo/shared';

/** The rules eval goals are drawn from, for the platform only. */
const router = Router();

router.use(requireAuth, requireSuperAdmin());

/**
 * @openapi
 * components:
 *   schemas:
 *     AiOrderingEvalRuleAction:
 *       description: >
 *         One action. A custom rule is an instruction or an order size; plain
 *         orders, sold-out items and guest styles come built in.
 *       oneOf:
 *         - type: object
 *           required: [kind]
 *           properties:
 *             kind:
 *               type: string
 *               enum: [plain, sold_out]
 *         - $ref: '#/components/schemas/AiOrderingEvalInstructionAction'
 *         - $ref: '#/components/schemas/AiOrderingEvalOrderSizeAction'
 *         - type: object
 *           required: [kind, style, value]
 *           properties:
 *             kind:
 *               type: string
 *               enum: [style]
 *             style:
 *               type: string
 *               enum: [delivery, naming, tone, options]
 *             value:
 *               type: string
 *               description: A value of that style.
 *     AiOrderingEvalInstructionAction:
 *       type: object
 *       required: [kind, text]
 *       properties:
 *         kind:
 *           type: string
 *           enum: [instruction]
 *         text:
 *           type: string
 *           minLength: 1
 *           maxLength: 500
 *           description: >
 *             What the guest does along the way. It must not change what the
 *             guest ends up with.
 *         needsOptions:
 *           type: boolean
 *           description: >
 *             The list to buy must hold a product with an option to change.
 *     AiOrderingEvalOrderSizeAction:
 *       type: object
 *       required: [kind, min, max]
 *       description: >
 *         How many different products the guest orders. `min` must not be above
 *         `max`.
 *       properties:
 *         kind:
 *           type: string
 *           enum: [order_size]
 *         min:
 *           type: integer
 *           minimum: 1
 *           maximum: 25
 *         max:
 *           type: integer
 *           minimum: 1
 *           maximum: 25
 *     AiOrderingEvalRule:
 *       type: object
 *       required: [id, name, action, builtIn]
 *       properties:
 *         id:
 *           type: string
 *         name:
 *           type: string
 *         action:
 *           $ref: '#/components/schemas/AiOrderingEvalRuleAction'
 *         builtIn:
 *           type: boolean
 *           description: Ships with the server and is read-only.
 *     SaveAiOrderingEvalRuleRequest:
 *       type: object
 *       required: [name, action]
 *       properties:
 *         name:
 *           type: string
 *           maxLength: 120
 *         action:
 *           oneOf:
 *             - $ref: '#/components/schemas/AiOrderingEvalInstructionAction'
 *             - $ref: '#/components/schemas/AiOrderingEvalOrderSizeAction'
 *     AiOrderingEvalRuleSuccessResponse:
 *       type: object
 *       properties:
 *         status:
 *           type: string
 *           example: success
 *         data:
 *           type: object
 *           properties:
 *             rule:
 *               $ref: '#/components/schemas/AiOrderingEvalRule'
 *   responses:
 *     AiOrderingEvalRuleInvalid:
 *       description: "`VALIDATION_ERROR`: invalid body"
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/ValidationErrorResponse'
 *           examples:
 *             validationError:
 *               value:
 *                 status: error
 *                 statusCode: 400
 *                 code: VALIDATION_ERROR
 *                 message: Invalid request body
 *                 details:
 *                   - path: name
 *                     message: "Too small: expected string to have >=1 characters"
 *     AiOrderingEvalRuleNotFound:
 *       description: "`AI_ORDERING_EVAL_RULE_NOT_FOUND`: no such rule"
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/ErrorResponse'
 *           examples:
 *             ruleNotFound:
 *               value:
 *                 status: error
 *                 statusCode: 404
 *                 code: AI_ORDERING_EVAL_RULE_NOT_FOUND
 *                 message: Rule not found
 */

/**
 * @openapi
 * /v1/admin/ai-ordering/eval-rules:
 *   get:
 *     tags:
 *       - Admin / AI Ordering
 *     summary: List eval rules, built-in ones first
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: The rules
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
 *                     rules:
 *                       type: array
 *                       items:
 *                         $ref: '#/components/schemas/AiOrderingEvalRule'
 *       401:
 *         $ref: '#/components/responses/AdminUnauthorized'
 *       403:
 *         $ref: '#/components/responses/AdminForbidden'
 *   post:
 *     tags:
 *       - Admin / AI Ordering
 *     summary: Create a custom eval rule
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/SaveAiOrderingEvalRuleRequest'
 *     responses:
 *       201:
 *         description: Rule created
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/AiOrderingEvalRuleSuccessResponse'
 *       400:
 *         $ref: '#/components/responses/AiOrderingEvalRuleInvalid'
 *       401:
 *         $ref: '#/components/responses/AdminUnauthorized'
 *       403:
 *         $ref: '#/components/responses/AdminForbidden'
 */
router.get<Record<string, never>, ListAiOrderingEvalRulesSuccessResponse>(
  '/',
  async (_req, res) => {
    const rules = await aiOrderingEvalRuleService.listRules();

    res.json({ status: 'success', data: { rules } });
  },
);

router.post<
  Record<string, never>,
  SaveAiOrderingEvalRuleSuccessResponse,
  SaveAiOrderingEvalRuleRequest
>('/', validate(saveAiOrderingEvalRuleRequestSchema), async (req, res) => {
  const rule = await aiOrderingEvalRuleService.createRule(req.body);

  res.status(201).json({ status: 'success', data: { rule } });
});

/**
 * @openapi
 * /v1/admin/ai-ordering/eval-rules/{ruleId}:
 *   put:
 *     tags:
 *       - Admin / AI Ordering
 *     summary: Replace a custom eval rule
 *     description: Changes every group that uses the rule.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: ruleId
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/SaveAiOrderingEvalRuleRequest'
 *     responses:
 *       200:
 *         description: Rule replaced
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/AiOrderingEvalRuleSuccessResponse'
 *       400:
 *         $ref: '#/components/responses/AiOrderingEvalRuleInvalid'
 *       401:
 *         $ref: '#/components/responses/AdminUnauthorized'
 *       403:
 *         $ref: '#/components/responses/AdminForbidden'
 *       404:
 *         $ref: '#/components/responses/AiOrderingEvalRuleNotFound'
 *       409:
 *         description: "`AI_ORDERING_EVAL_BUILT_IN_READ_ONLY`: a built-in rule"
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *             examples:
 *               builtIn:
 *                 value:
 *                   status: error
 *                   statusCode: 409
 *                   code: AI_ORDERING_EVAL_BUILT_IN_READ_ONLY
 *                   message: Built-in rules and groups cannot be changed
 *   delete:
 *     tags:
 *       - Admin / AI Ordering
 *     summary: Delete a custom eval rule no group uses
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: ruleId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Rule deleted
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
 *                     id:
 *                       type: string
 *       401:
 *         $ref: '#/components/responses/AdminUnauthorized'
 *       403:
 *         $ref: '#/components/responses/AdminForbidden'
 *       404:
 *         $ref: '#/components/responses/AiOrderingEvalRuleNotFound'
 *       409:
 *         description: >
 *           `AI_ORDERING_EVAL_BUILT_IN_READ_ONLY`: a built-in rule;
 *           `AI_ORDERING_EVAL_RULE_IN_USE`: groups still use it
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *             examples:
 *               builtIn:
 *                 value:
 *                   status: error
 *                   statusCode: 409
 *                   code: AI_ORDERING_EVAL_BUILT_IN_READ_ONLY
 *                   message: Built-in rules and groups cannot be changed
 *               inUse:
 *                 value:
 *                   status: error
 *                   statusCode: 409
 *                   code: AI_ORDERING_EVAL_RULE_IN_USE
 *                   message: "The rule is used by: Drinks"
 *                   details:
 *                     groups:
 *                       - id: 64b000000000000000000001
 *                         name: Drinks
 */
router.put<
  AiOrderingEvalRuleParams,
  SaveAiOrderingEvalRuleSuccessResponse,
  SaveAiOrderingEvalRuleRequest
>(
  '/:ruleId',
  validate(aiOrderingEvalRuleParamsSchema, 'params'),
  validate(saveAiOrderingEvalRuleRequestSchema),
  async (req, res) => {
    const rule = await aiOrderingEvalRuleService.updateRule(
      req.params.ruleId,
      req.body,
    );

    res.json({ status: 'success', data: { rule } });
  },
);

router.delete<
  AiOrderingEvalRuleParams,
  DeleteAiOrderingEvalRuleSuccessResponse
>(
  '/:ruleId',
  validate(aiOrderingEvalRuleParamsSchema, 'params'),
  async (req, res) => {
    await aiOrderingEvalRuleService.deleteRule(req.params.ruleId);

    res.json({ status: 'success', data: { id: req.params.ruleId } });
  },
);

export default router;
