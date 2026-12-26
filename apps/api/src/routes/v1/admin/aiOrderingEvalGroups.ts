import {
  aiOrderingEvalGroupParamsSchema,
  listAiOrderingEvalGroupsQuerySchema,
  saveAiOrderingEvalGroupRequestSchema,
} from '@repo/shared';
import { requireAuth, requireSuperAdmin } from '@src/middlewares/auth';
import { validate } from '@src/middlewares/validate';
import { aiOrderingEvalRuleService } from '@src/services/aiOrderingEvalRule.service';
import { Router } from 'express';

import type {
  AiOrderingEvalGroupParams,
  DeleteAiOrderingEvalGroupSuccessResponse,
  ListAiOrderingEvalGroupsSuccessResponse,
  SaveAiOrderingEvalGroupRequest,
  SaveAiOrderingEvalGroupSuccessResponse,
} from '@repo/shared';

/** The named lists of rules eval goals are drawn from, for the platform only. */
const router = Router();

router.use(requireAuth, requireSuperAdmin());

/**
 * @openapi
 * components:
 *   schemas:
 *     AiOrderingEvalGroup:
 *       type: object
 *       required: [id, name, ruleIds, builtIn]
 *       properties:
 *         id:
 *           type: string
 *         name:
 *           type: string
 *         ruleIds:
 *           type: array
 *           items:
 *             type: string
 *         storeId:
 *           type: string
 *           description: The only store that can use the group. Absent when shared.
 *         storeName:
 *           type: object
 *           description: The store's name by locale, when groups are listed. Absent when shared or the store is gone.
 *           additionalProperties:
 *             type: string
 *         organizationId:
 *           type: string
 *           description: The store's organization, present with `storeName`.
 *         builtIn:
 *           type: boolean
 *           description: Ships with the server and is read-only.
 *     SaveAiOrderingEvalGroupRequest:
 *       type: object
 *       required: [name, ruleIds]
 *       properties:
 *         name:
 *           type: string
 *           maxLength: 120
 *         ruleIds:
 *           type: array
 *           minItems: 1
 *           maxItems: 50
 *           uniqueItems: true
 *           items:
 *             type: string
 *         storeId:
 *           type: string
 *           description: Left out, the group is shared by every store.
 *     AiOrderingEvalGroupSuccessResponse:
 *       type: object
 *       properties:
 *         status:
 *           type: string
 *           example: success
 *         data:
 *           type: object
 *           properties:
 *             group:
 *               $ref: '#/components/schemas/AiOrderingEvalGroup'
 *   responses:
 *     AiOrderingEvalGroupInvalid:
 *       description: >
 *         `VALIDATION_ERROR`: invalid body;
 *         `AI_ORDERING_EVAL_GROUP_RULE_UNKNOWN`: a ruleId names no rule
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/ErrorResponse'
 *           examples:
 *             validationError:
 *               value:
 *                 status: error
 *                 statusCode: 400
 *                 code: VALIDATION_ERROR
 *                 message: Invalid request body
 *                 details:
 *                   - path: ruleIds
 *                     message: ruleIds must be distinct.
 *             unknownRule:
 *               value:
 *                 status: error
 *                 statusCode: 400
 *                 code: AI_ORDERING_EVAL_GROUP_RULE_UNKNOWN
 *                 message: "No such rule: 64b000000000000000000009"
 *     AiOrderingEvalGroupNotFound:
 *       description: "`AI_ORDERING_EVAL_GROUP_NOT_FOUND`: no such group"
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/ErrorResponse'
 *           examples:
 *             groupNotFound:
 *               value:
 *                 status: error
 *                 statusCode: 404
 *                 code: AI_ORDERING_EVAL_GROUP_NOT_FOUND
 *                 message: Group not found
 *     AiOrderingEvalGroupStoreNotFound:
 *       description: "`STORE_NOT_FOUND`: no such store"
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/ErrorResponse'
 *           examples:
 *             storeNotFound:
 *               value:
 *                 status: error
 *                 statusCode: 404
 *                 code: STORE_NOT_FOUND
 *                 message: Store not found
 *     AiOrderingEvalGroupOrStoreNotFound:
 *       description: >
 *         `AI_ORDERING_EVAL_GROUP_NOT_FOUND`: no such group;
 *         `STORE_NOT_FOUND`: no such store
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/ErrorResponse'
 *           examples:
 *             groupNotFound:
 *               value:
 *                 status: error
 *                 statusCode: 404
 *                 code: AI_ORDERING_EVAL_GROUP_NOT_FOUND
 *                 message: Group not found
 *             storeNotFound:
 *               value:
 *                 status: error
 *                 statusCode: 404
 *                 code: STORE_NOT_FOUND
 *                 message: Store not found
 *     AiOrderingEvalGroupReadOnly:
 *       description: "`AI_ORDERING_EVAL_BUILT_IN_READ_ONLY`: a built-in group"
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/ErrorResponse'
 *           examples:
 *             builtIn:
 *               value:
 *                 status: error
 *                 statusCode: 409
 *                 code: AI_ORDERING_EVAL_BUILT_IN_READ_ONLY
 *                 message: Built-in rules and groups cannot be changed
 */

/**
 * @openapi
 * /v1/admin/ai-ordering/eval-groups:
 *   get:
 *     tags:
 *       - Admin / AI Ordering
 *     summary: List eval groups, built-in ones first
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: storeId
 *         required: false
 *         description: >
 *           Only what this store can use: built-in, shared and its own groups.
 *           Left out, every group.
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: The groups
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
 *                     groups:
 *                       type: array
 *                       items:
 *                         $ref: '#/components/schemas/AiOrderingEvalGroup'
 *       400:
 *         description: "`VALIDATION_ERROR`: invalid query"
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
 *                       message: "Too small: expected string to have >=1 characters"
 *       401:
 *         $ref: '#/components/responses/AdminUnauthorized'
 *       403:
 *         $ref: '#/components/responses/AdminForbidden'
 *   post:
 *     tags:
 *       - Admin / AI Ordering
 *     summary: Create an eval group
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/SaveAiOrderingEvalGroupRequest'
 *     responses:
 *       201:
 *         description: Group created
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/AiOrderingEvalGroupSuccessResponse'
 *       400:
 *         $ref: '#/components/responses/AiOrderingEvalGroupInvalid'
 *       401:
 *         $ref: '#/components/responses/AdminUnauthorized'
 *       403:
 *         $ref: '#/components/responses/AdminForbidden'
 *       404:
 *         $ref: '#/components/responses/AiOrderingEvalGroupStoreNotFound'
 */
router.get<Record<string, never>, ListAiOrderingEvalGroupsSuccessResponse>(
  '/',
  async (req, res) => {
    const { storeId } = listAiOrderingEvalGroupsQuerySchema.parse(req.query);
    const groups = await aiOrderingEvalRuleService.listGroups(storeId);

    res.json({ status: 'success', data: { groups } });
  },
);

router.post<
  Record<string, never>,
  SaveAiOrderingEvalGroupSuccessResponse,
  SaveAiOrderingEvalGroupRequest
>('/', validate(saveAiOrderingEvalGroupRequestSchema), async (req, res) => {
  const group = await aiOrderingEvalRuleService.createGroup(req.body);

  res.status(201).json({ status: 'success', data: { group } });
});

/**
 * @openapi
 * /v1/admin/ai-ordering/eval-groups/{groupId}:
 *   put:
 *     tags:
 *       - Admin / AI Ordering
 *     summary: Replace a custom eval group
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: groupId
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/SaveAiOrderingEvalGroupRequest'
 *     responses:
 *       200:
 *         description: Group replaced
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/AiOrderingEvalGroupSuccessResponse'
 *       400:
 *         $ref: '#/components/responses/AiOrderingEvalGroupInvalid'
 *       401:
 *         $ref: '#/components/responses/AdminUnauthorized'
 *       403:
 *         $ref: '#/components/responses/AdminForbidden'
 *       404:
 *         $ref: '#/components/responses/AiOrderingEvalGroupOrStoreNotFound'
 *       409:
 *         $ref: '#/components/responses/AiOrderingEvalGroupReadOnly'
 *   delete:
 *     tags:
 *       - Admin / AI Ordering
 *     summary: Delete a custom eval group
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: groupId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Group deleted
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
 *         $ref: '#/components/responses/AiOrderingEvalGroupNotFound'
 *       409:
 *         $ref: '#/components/responses/AiOrderingEvalGroupReadOnly'
 */
router.put<
  AiOrderingEvalGroupParams,
  SaveAiOrderingEvalGroupSuccessResponse,
  SaveAiOrderingEvalGroupRequest
>(
  '/:groupId',
  validate(aiOrderingEvalGroupParamsSchema, 'params'),
  validate(saveAiOrderingEvalGroupRequestSchema),
  async (req, res) => {
    const group = await aiOrderingEvalRuleService.updateGroup(
      req.params.groupId,
      req.body,
    );

    res.json({ status: 'success', data: { group } });
  },
);

router.delete<
  AiOrderingEvalGroupParams,
  DeleteAiOrderingEvalGroupSuccessResponse
>(
  '/:groupId',
  validate(aiOrderingEvalGroupParamsSchema, 'params'),
  async (req, res) => {
    await aiOrderingEvalRuleService.deleteGroup(req.params.groupId);

    res.json({ status: 'success', data: { id: req.params.groupId } });
  },
);

export default router;
