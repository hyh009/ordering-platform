import {
  aiOrderingConversationParamsSchema,
  listAiOrderingConversationsQuerySchema,
} from '@repo/shared';
import { requireAuth, requireSuperAdmin } from '@src/middlewares/auth';
import { validate } from '@src/middlewares/validate';
import { aiOrderingReviewService } from '@src/services/aiOrderingReview.service';
import { Router } from 'express';

import type {
  AiOrderingConversationParams,
  GetAiOrderingConversationSuccessResponse,
  ListAiOrderingConversationsSuccessResponse,
} from '@repo/shared';

/**
 * The platform's own read of stored conversations.
 *
 * It exists next to the merchant's because the two answer to different
 * authorities: a merchant reads their own store through their organization
 * membership, and the platform reads any store through `isSuperAdmin`. The
 * detail here also carries the prompt, which is the platform's text and not a
 * merchant's to read — the reason this is a route of its own rather than a
 * branch inside the merchant handler.
 */
const router = Router();

type StoreParams = { storeId: string };

/**
 * @openapi
 * components:
 *   responses:
 *     AdminUnauthorized:
 *       description: Missing or invalid access token
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/ErrorResponse'
 *           examples:
 *             unauthorized:
 *               value:
 *                 status: error
 *                 statusCode: 401
 *                 code: UNAUTHORIZED
 *                 message: Authentication required
 *     AdminForbidden:
 *       description: Not a platform super admin
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/ErrorResponse'
 *           examples:
 *             forbidden:
 *               value:
 *                 status: error
 *                 statusCode: 403
 *                 code: FORBIDDEN
 *                 message: Insufficient platform permissions
 *   schemas:
 *     AiOrderingCartItemUpdate:
 *       type: object
 *       properties:
 *         quantity:
 *           type: integer
 *           minimum: 1
 *           maximum: 99
 *         selectedOptions:
 *           type: array
 *           items:
 *             type: object
 *             required: [modifierId, optionId]
 *             properties:
 *               modifierId:
 *                 type: string
 *               optionId:
 *                 type: string
 *         notes:
 *           type: string
 *           nullable: true
 *           maxLength: 500
 *     AiOrderingChoiceGroup:
 *       type: object
 *       required: [modifierId, label, isRequired, minSelect, maxSelect, options, selectedOptionIds]
 *       properties:
 *         modifierId:
 *           type: string
 *         label:
 *           type: string
 *         isRequired:
 *           type: boolean
 *         minSelect:
 *           type: integer
 *           minimum: 0
 *         maxSelect:
 *           type: integer
 *           minimum: 1
 *         options:
 *           type: array
 *           items:
 *             type: object
 *             required: [optionId, label, priceAdjustment]
 *             properties:
 *               optionId:
 *                 type: string
 *               label:
 *                 type: string
 *               priceAdjustment:
 *                 type: number
 *         selectedOptionIds:
 *           type: array
 *           items:
 *             type: string
 *     AiOrderingOperation:
 *       oneOf:
 *         - type: object
 *           required: [type, operationId, summary, item]
 *           properties:
 *             type:
 *               type: string
 *               enum: [add_item]
 *             operationId:
 *               type: string
 *             summary:
 *               type: string
 *             item:
 *               $ref: '#/components/schemas/CartItemInput'
 *             choices:
 *               type: array
 *               items:
 *                 $ref: '#/components/schemas/AiOrderingChoiceGroup'
 *             summaryWithoutChoices:
 *               type: string
 *         - type: object
 *           required: [type, operationId, summary, itemId, item]
 *           properties:
 *             type:
 *               type: string
 *               enum: [update_own_item]
 *             operationId:
 *               type: string
 *             summary:
 *               type: string
 *             itemId:
 *               type: string
 *             item:
 *               $ref: '#/components/schemas/AiOrderingCartItemUpdate'
 *             choices:
 *               type: array
 *               items:
 *                 $ref: '#/components/schemas/AiOrderingChoiceGroup'
 *             summaryWithoutChoices:
 *               type: string
 *         - type: object
 *           required: [type, operationId, summary, itemId]
 *           properties:
 *             type:
 *               type: string
 *               enum: [remove_own_item]
 *             operationId:
 *               type: string
 *             summary:
 *               type: string
 *             itemId:
 *               type: string
 *     AiOrderingResponse:
 *       description: What the assistant answered, told apart by `type`.
 *       oneOf:
 *         - type: object
 *           required: [type, reply]
 *           properties:
 *             type:
 *               type: string
 *               enum: [message]
 *             reply:
 *               type: string
 *         - type: object
 *           required: [type, reply, promptId, question, inputMode, options, allowFreeText]
 *           properties:
 *             type:
 *               type: string
 *               enum: [choices]
 *             reply:
 *               type: string
 *             promptId:
 *               type: string
 *             question:
 *               type: string
 *             inputMode:
 *               type: string
 *               enum: [single_choice, yes_no]
 *             options:
 *               type: array
 *               items:
 *                 type: object
 *                 required: [id, label]
 *                 properties:
 *                   id:
 *                     type: string
 *                   label:
 *                     type: string
 *                   description:
 *                     type: string
 *             allowFreeText:
 *               type: boolean
 *               enum: [true]
 *         - type: object
 *           required: [type, reply, productIds]
 *           properties:
 *             type:
 *               type: string
 *               enum: [products]
 *             reply:
 *               type: string
 *             shownSetId:
 *               type: string
 *             productIds:
 *               type: array
 *               items:
 *                 type: string
 *             categoryId:
 *               type: string
 *         - type: object
 *           required: [type, reply, proposalId, confirmationRequired, operations]
 *           properties:
 *             type:
 *               type: string
 *               enum: [proposal]
 *             reply:
 *               type: string
 *             proposalId:
 *               type: string
 *             confirmationRequired:
 *               type: boolean
 *             operations:
 *               type: array
 *               items:
 *                 $ref: '#/components/schemas/AiOrderingOperation'
 *         - type: object
 *           required: [type, reply, reason]
 *           properties:
 *             type:
 *               type: string
 *               enum: [unanswered]
 *             reply:
 *               type: string
 *             reason:
 *               type: string
 *               enum: [missing_product_info, out_of_scope, unclear_request]
 *             productId:
 *               type: string
 *     AiOrderingModelOutput:
 *       type: object
 *       required: [toolCalls, text]
 *       properties:
 *         toolCalls:
 *           type: array
 *           items:
 *             type: object
 *             required: [name]
 *             properties:
 *               name:
 *                 type: string
 *               args:
 *                 description: The tool's arguments. The shape differs per tool.
 *         text:
 *           type: string
 *     AiOrderingPlatformReviewTurn:
 *       allOf:
 *         - $ref: '#/components/schemas/AiOrderingReviewTurn'
 *         - type: object
 *           properties:
 *             response:
 *               $ref: '#/components/schemas/AiOrderingResponse'
 *             modelOutput:
 *               $ref: '#/components/schemas/AiOrderingModelOutput'
 *             modelTrace:
 *               type: object
 *               required: [currentTurn, calls]
 *               properties:
 *                 currentTurn:
 *                   type: string
 *                 history:
 *                   type: string
 *                 preludeHash:
 *                   type: string
 *                 calls:
 *                   type: array
 *                   items:
 *                     type: object
 *                     required: [toolNames]
 *                     properties:
 *                       toolNames:
 *                         type: array
 *                         items:
 *                           type: string
 *                       feedback:
 *                         type: string
 *                       output:
 *                         $ref: '#/components/schemas/AiOrderingModelOutput'
 *                       error:
 *                         type: string
 *             guestAdjustments:
 *               type: array
 *               items:
 *                 type: object
 *                 required: [operationId, proposed, applied]
 *                 properties:
 *                   operationId:
 *                     type: string
 *                   proposed:
 *                     type: string
 *                   applied:
 *                     type: string
 *     AiOrderingPromptPrelude:
 *       type: object
 *       required: [hash, coreInstructions, tools, storeData, createdAt]
 *       properties:
 *         hash:
 *           type: string
 *         coreInstructions:
 *           type: string
 *         tools:
 *           type: string
 *         storeData:
 *           type: string
 *         createdAt:
 *           type: string
 *           format: date-time
 *     AiOrderingConversationListSuccessResponse:
 *       type: object
 *       required: [status, data]
 *       properties:
 *         status:
 *           type: string
 *           enum: [success]
 *         data:
 *           type: object
 *           required: [conversations, total, page, pageSize]
 *           properties:
 *             conversations:
 *               type: array
 *               items:
 *                 $ref: '#/components/schemas/AiOrderingConversationSummary'
 *             total:
 *               type: integer
 *             page:
 *               type: integer
 *             pageSize:
 *               type: integer
 *     AiOrderingPlatformConversationSuccessResponse:
 *       type: object
 *       required: [status, data]
 *       properties:
 *         status:
 *           type: string
 *           enum: [success]
 *         data:
 *           type: object
 *           required: [conversation]
 *           properties:
 *             conversation:
 *               type: object
 *               required: [id, storeId, cartId, participantId, turns, createdAt, updatedAt]
 *               properties:
 *                 id:
 *                   type: string
 *                 storeId:
 *                   type: string
 *                 cartId:
 *                   type: string
 *                 participantId:
 *                   type: string
 *                 summary:
 *                   type: string
 *                 turns:
 *                   type: array
 *                   items:
 *                     $ref: '#/components/schemas/AiOrderingPlatformReviewTurn'
 *                 promptPreludes:
 *                   type: array
 *                   description: Absent when none are stored.
 *                   items:
 *                     $ref: '#/components/schemas/AiOrderingPromptPrelude'
 *                 createdAt:
 *                   type: string
 *                   format: date-time
 *                 updatedAt:
 *                   type: string
 *                   format: date-time
 */

/**
 * @openapi
 * /v1/admin/ai-ordering/stores/{storeId}/conversations:
 *   get:
 *     tags:
 *       - Admin / AI Ordering
 *     summary: List a store's assistant conversations
 *     description: >-
 *       The same page the store's own staff read, reachable for any store
 *       without an organization membership.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: storeId
 *         required: true
 *         schema:
 *           type: string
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
 *         description: A page of conversations, empty for an unknown store
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/AiOrderingConversationListSuccessResponse'
 *       400:
 *         description: "`VALIDATION_ERROR`: invalid `page` or `pageSize`"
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
 *                     - path: pageSize
 *                       message: "Too big: expected number to be <=100"
 *       401:
 *         $ref: '#/components/responses/AdminUnauthorized'
 *       403:
 *         $ref: '#/components/responses/AdminForbidden'
 */
router.get<StoreParams, ListAiOrderingConversationsSuccessResponse>(
  '/stores/:storeId/conversations',
  requireAuth,
  requireSuperAdmin(),
  async (req, res) => {
    const query = listAiOrderingConversationsQuerySchema.parse(req.query);
    const result = await aiOrderingReviewService.listConversations(
      req.params.storeId,
      query,
    );

    res.json({ status: 'success', data: result });
  },
);

/**
 * @openapi
 * /v1/admin/ai-ordering/stores/{storeId}/conversations/{conversationId}:
 *   get:
 *     tags:
 *       - Admin / AI Ordering
 *     summary: Read one conversation with the prompt it was answered under
 *     description: >-
 *       Carries `promptPreludes`: the core instructions, tool definitions and
 *       store data as they were sent, kept once per distinct text. A turn names
 *       the one it used through `modelTrace.preludeHash`. Turns recorded before
 *       preludes were stored have none, and the field is then absent.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: storeId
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
 *         description: The conversation, its turns, and the prompt behind them
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/AiOrderingPlatformConversationSuccessResponse'
 *       400:
 *         description: "`VALIDATION_ERROR`: invalid path parameter"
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
 *                     - path: conversationId
 *                       message: "Too big: expected string to have <=120 characters"
 *       401:
 *         $ref: '#/components/responses/AdminUnauthorized'
 *       403:
 *         $ref: '#/components/responses/AdminForbidden'
 *       404:
 *         description: No such conversation in this store
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *             examples:
 *               conversationNotFound:
 *                 value:
 *                   status: error
 *                   statusCode: 404
 *                   code: AI_ORDERING_CONVERSATION_NOT_FOUND
 *                   message: Conversation not found
 */
router.get<
  AiOrderingConversationParams,
  GetAiOrderingConversationSuccessResponse
>(
  '/stores/:storeId/conversations/:conversationId',
  requireAuth,
  requireSuperAdmin(),
  validate(aiOrderingConversationParamsSchema, 'params'),
  async (req, res) => {
    const conversation =
      await aiOrderingReviewService.getConversationWithPrompt(
        req.params.storeId,
        req.params.conversationId,
      );

    res.json({ status: 'success', data: { conversation } });
  },
);

export default router;
