import {
  aiOrderingEvalConversationParamsSchema,
  aiOrderingEvalRunParamsSchema,
  listAiOrderingEvalRunsQuerySchema,
  saveAiOrderingEvalGradeRequestSchema,
  startAiOrderingEvalRunRequestSchema,
} from '@repo/shared';
import { requireAuth, requireSuperAdmin } from '@src/middlewares/auth';
import { validate } from '@src/middlewares/validate';
import { aiOrderingEvalGradingService } from '@src/services/aiOrderingEvalGrading.service';
import { aiOrderingEvalRunService } from '@src/services/aiOrderingEvalRun.service';
import { Router } from 'express';

import type {
  AiOrderingEvalConversationParams,
  AiOrderingEvalRunParams,
  CancelAiOrderingEvalRunSuccessResponse,
  GetAiOrderingEvalConversationSuccessResponse,
  GetAiOrderingEvalRunSuccessResponse,
  ListAiOrderingEvalRunsSuccessResponse,
  SaveAiOrderingEvalGradeRequest,
  StartAiOrderingEvalGradingSuccessResponse,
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
 * components:
 *   schemas:
 *     AiOrderingEvalStatus:
 *       type: string
 *       enum: [pending, running, finished, cancelled, interrupted, failed]
 *     AiOrderingEvalRunSummary:
 *       type: object
 *       required: [id, organizationId, storeId, status, versionId, models, goalCount, counts, stopReasonCounts, createdByUserId, createdAt, updatedAt]
 *       properties:
 *         id:
 *           type: string
 *           example: eval-run-123
 *         organizationId:
 *           type: string
 *         storeId:
 *           type: string
 *         status:
 *           $ref: '#/components/schemas/AiOrderingEvalStatus'
 *         versionId:
 *           type: string
 *           description: The prompt version the assistant ran.
 *         guestVersion:
 *           type: string
 *           description: The simulated guest's version. Absent on runs stored before it had one.
 *         models:
 *           type: object
 *           required: [assistant, simulator]
 *           properties:
 *             assistant:
 *               $ref: '#/components/schemas/AiOrderingEvalModelChoice'
 *             simulator:
 *               $ref: '#/components/schemas/AiOrderingEvalModelChoice'
 *         turnBudget:
 *           type: integer
 *         pickMode:
 *           type: string
 *           enum: [alternate, click, talk]
 *           description: How the simulated guest is told to choose card options.
 *         goalCount:
 *           type: integer
 *         counts:
 *           type: object
 *           description: The run's conversations by status.
 *           required: [pending, running, finished, cancelled, interrupted, failed]
 *           properties:
 *             pending:
 *               type: integer
 *             running:
 *               type: integer
 *             finished:
 *               type: integer
 *             cancelled:
 *               type: integer
 *             interrupted:
 *               type: integer
 *             failed:
 *               type: integer
 *         stopReasonCounts:
 *           type: object
 *           description: The conversations that have a stop reason, by it. Reasons with none are left out.
 *           additionalProperties:
 *             type: integer
 *           example: { done: 3, stalled: 1 }
 *         storeName:
 *           $ref: '#/components/schemas/LocalizedString'
 *         rerunOfRunId:
 *           type: string
 *         createdByUserId:
 *           type: string
 *         error:
 *           type: string
 *           description: Why the run itself failed.
 *         startedAt:
 *           type: string
 *           format: date-time
 *         finishedAt:
 *           type: string
 *           format: date-time
 *         createdAt:
 *           type: string
 *           format: date-time
 *         updatedAt:
 *           type: string
 *           format: date-time
 *     AiOrderingEvalGoal:
 *       type: object
 *       required: [id, source, seed, locale, rules, knobs, endType, steps]
 *       properties:
 *         id:
 *           type: string
 *         source:
 *           type: string
 *           enum: [pinned, sampled]
 *         seed:
 *           type: integer
 *         locale:
 *           type: string
 *           enum: [en, zh-TW]
 *         rules:
 *           type: array
 *           items:
 *             type: string
 *         knobs:
 *           type: object
 *           required: [delivery, naming, tone, options]
 *           properties:
 *             delivery:
 *               type: string
 *               enum: [all_at_once, one_by_one]
 *             naming:
 *               type: string
 *               enum: [exact, casual]
 *             tone:
 *               type: string
 *               enum: [polite, brief, chatty]
 *             options:
 *               type: string
 *               enum: [say_all, wait_to_be_asked]
 *         endType:
 *           type: string
 *           enum: [complete, abandon, question, sold_out]
 *         steps:
 *           type: array
 *           items:
 *             type: object
 *             required: [text, kind]
 *             properties:
 *               text:
 *                 type: string
 *               kind:
 *                 type: string
 *                 enum: [order, landmine, question, end]
 *               ruleName:
 *                 type: string
 *                 description: The rule a one-off task step comes from.
 *               expectedCart:
 *                 type: array
 *                 items:
 *                   type: object
 *                   required: [productId, quantity]
 *                   properties:
 *                     productId:
 *                       type: string
 *                     quantity:
 *                       type: integer
 *                     optionIds:
 *                       type: array
 *                       items:
 *                         type: string
 *         answers:
 *           type: array
 *           items:
 *             type: object
 *             required: [productId, modifierId, optionIds]
 *             properties:
 *               productId:
 *                 type: string
 *               modifierId:
 *                 type: string
 *               optionIds:
 *                 type: array
 *                 items:
 *                   type: string
 *         maxTurns:
 *           type: integer
 *     AiOrderingEvalMenu:
 *       description: The public menu as read when the run started.
 *       allOf:
 *         - $ref: '#/components/schemas/PublicMenu'
 *         - type: object
 *           required: [tags]
 *           properties:
 *             tags:
 *               type: array
 *               items:
 *                 type: object
 *                 required: [id, name]
 *                 properties:
 *                   id:
 *                     type: string
 *                   name:
 *                     $ref: '#/components/schemas/LocalizedString'
 *                   color:
 *                     type: string
 *             groups:
 *               type: array
 *               items:
 *                 type: object
 *                 properties:
 *                   category:
 *                     type: object
 *                     nullable: true
 *                     properties:
 *                       availabilityRules:
 *                         type: array
 *                         items:
 *                           $ref: '#/components/schemas/AvailabilityRule'
 *                   products:
 *                     type: array
 *                     items:
 *                       type: object
 *                       properties:
 *                         tagIds:
 *                           type: array
 *                           items:
 *                             type: string
 *     AiOrderingEvalConversationSummary:
 *       type: object
 *       required: [id, runId, index, goalId, locale, status, assistantRuns, turnCount, cartGrade, grading]
 *       properties:
 *         grading:
 *           $ref: '#/components/schemas/AiOrderingEvalConversationGrading'
 *         id:
 *           type: string
 *           example: eval-conversation-123
 *         runId:
 *           type: string
 *         index:
 *           type: integer
 *           description: The goal's position in the run, from 0.
 *         goalId:
 *           type: string
 *         locale:
 *           type: string
 *           enum: [en, zh-TW]
 *         status:
 *           $ref: '#/components/schemas/AiOrderingEvalStatus'
 *         stopReason:
 *           type: string
 *           enum: [done, gave_up, budget_exceeded, stalled, sim_format_error, simulator_error, assistant_error, timeout, cancelled, error]
 *         stopDetail:
 *           type: string
 *         assistantRuns:
 *           type: integer
 *         turnCount:
 *           type: integer
 *         cartGrade:
 *           type: string
 *           enum: [pass, fail, ungraded]
 *           description: The final cart against the goal's expected cart, computed when read. The carts are compared for a finished conversation whose goal says what to expect and which stopped by `done`, `stalled` or `budget_exceeded`; any other is `ungraded`.
 *         error:
 *           type: string
 *         startedAt:
 *           type: string
 *           format: date-time
 *         finishedAt:
 *           type: string
 *           format: date-time
 *     AiOrderingEvalCartLine:
 *       type: object
 *       required: [itemId, productId, quantity, optionIds]
 *       properties:
 *         itemId:
 *           type: string
 *         productId:
 *           type: string
 *         quantity:
 *           type: integer
 *         optionIds:
 *           type: array
 *           items:
 *             type: string
 *     AiOrderingEvalTurnEvent:
 *       oneOf:
 *         - type: object
 *           required: [type, raw, reply, attempts, durationMs]
 *           properties:
 *             type:
 *               type: string
 *               enum: [simulator]
 *             raw:
 *               type: string
 *             reply:
 *               type: object
 *               required: [message, leaves]
 *               properties:
 *                 message:
 *                   type: string
 *                 leaves:
 *                   type: boolean
 *                   description: The guest ended the conversation.
 *                 submits:
 *                   type: boolean
 *                   description: When `leaves`, true if it ended by submitting the order. Older records lack it.
 *                 givesUp:
 *                   type: boolean
 *                   description: True when the guest gave up.
 *                 card:
 *                   type: object
 *                   description: The card markers the reply held, by name.
 *                   required: [decisions, picks, malformedPicks]
 *                   properties:
 *                     decisions:
 *                       type: array
 *                       items:
 *                         type: string
 *                         enum: [accept, reject]
 *                     picks:
 *                       type: array
 *                       items:
 *                         type: object
 *                         required: [item, choice, option]
 *                         properties:
 *                           item:
 *                             type: string
 *                           choice:
 *                             type: string
 *                           option:
 *                             type: string
 *                     malformedPicks:
 *                       type: array
 *                       items:
 *                         type: string
 *                 notes:
 *                   type: array
 *                   description: The guest's notes to itself, never sent to the assistant.
 *                   items:
 *                     type: string
 *             attempts:
 *               type: integer
 *             durationMs:
 *               type: number
 *         - type: object
 *           required: [type, message, response, durationMs]
 *           properties:
 *             type:
 *               type: string
 *               enum: [assistant]
 *             message:
 *               type: string
 *             answer:
 *               type: object
 *               required: [promptId, optionId]
 *               properties:
 *                 promptId:
 *                   type: string
 *                 optionId:
 *                   type: string
 *             response:
 *               $ref: '#/components/schemas/AiOrderingResponse'
 *             durationMs:
 *               type: number
 *         - type: object
 *           required: [type, proposalId, decision, durationMs]
 *           properties:
 *             type:
 *               type: string
 *               enum: [decision]
 *             proposalId:
 *               type: string
 *             decision:
 *               type: string
 *               enum: [accept, reject]
 *             resolvedChoices:
 *               type: array
 *               description: The choices the guest answered on the card, by id.
 *               items:
 *                 type: object
 *                 required: [operationId, modifierId, optionIds]
 *                 properties:
 *                   operationId:
 *                     type: string
 *                   modifierId:
 *                     type: string
 *                   optionIds:
 *                     type: array
 *                     items:
 *                       type: string
 *             messageFollows:
 *               type: boolean
 *               description: Text written beside the accept was to be sent after it.
 *             reply:
 *               type: string
 *             durationMs:
 *               type: number
 *         - type: object
 *           required: [type, kind, detail]
 *           properties:
 *             type:
 *               type: string
 *               enum: [guard]
 *             kind:
 *               type: string
 *               enum: [end_after_answer]
 *             detail:
 *               type: string
 *     AiOrderingEvalGuestTraceMessage:
 *       type: object
 *       required: [role]
 *       properties:
 *         role:
 *           type: string
 *           example: system
 *         content:
 *           type: string
 *           description: Absent when `ref` stands in for the text.
 *         ref:
 *           type: string
 *           enum: [brief]
 *           description: The conversation's `brief`, stored once.
 *     AiOrderingEvalTraceMessage:
 *       type: object
 *       required: [role]
 *       properties:
 *         role:
 *           type: string
 *           example: system
 *         content:
 *           type: string
 *           description: Absent when `prelude` stands in for the text.
 *         prelude:
 *           type: object
 *           required: [hash, part]
 *           properties:
 *             hash:
 *               type: string
 *             part:
 *               type: string
 *               enum: [core_instructions, store_data]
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
 *         toolCallId:
 *           type: string
 *     AiOrderingEvalConversationDetail:
 *       allOf:
 *         - $ref: '#/components/schemas/AiOrderingEvalConversationSummary'
 *         - type: object
 *           required: [goal, seed, models, turns, invalidOutputs, finalOwnCart]
 *           properties:
 *             goal:
 *               $ref: '#/components/schemas/AiOrderingEvalGoal'
 *             seed:
 *               type: integer
 *             models:
 *               type: object
 *               description: Each as `provider/model`. Empty until recorded.
 *               properties:
 *                 simulator:
 *                   type: string
 *                 assistant:
 *                   type: string
 *             brief:
 *               type: string
 *               description: The brief the guest model was given.
 *             gradingTranscript:
 *               description: What the latest grading attempt sent each grader, and its raw answers. Absent when none is stored.
 *               oneOf:
 *                 - type: object
 *                   description: `assistant` is absent when the guest grader did not succeed.
 *                   required: [guest, at]
 *                   properties:
 *                     guest:
 *                       $ref: '#/components/schemas/AiOrderingEvalGraderTranscript'
 *                     assistant:
 *                       $ref: '#/components/schemas/AiOrderingEvalGraderTranscript'
 *                     at:
 *                       type: string
 *                       format: date-time
 *                 - description: An attempt stored before the graders were split.
 *                   allOf:
 *                     - $ref: '#/components/schemas/AiOrderingEvalGraderTranscript'
 *                     - type: object
 *                       required: [at]
 *                       properties:
 *                         at:
 *                           type: string
 *                           format: date-time
 *             turns:
 *               type: array
 *               items:
 *                 type: object
 *                 required: [turnNumber, events, cartAfter]
 *                 properties:
 *                   turnNumber:
 *                     type: integer
 *                   events:
 *                     type: array
 *                     items:
 *                       $ref: '#/components/schemas/AiOrderingEvalTurnEvent'
 *                   cartAfter:
 *                     type: array
 *                     items:
 *                       $ref: '#/components/schemas/AiOrderingEvalCartLine'
 *             invalidOutputs:
 *               type: array
 *               items:
 *                 type: object
 *                 required: [turnNumber, attempt, raw, error]
 *                 properties:
 *                   turnNumber:
 *                     type: integer
 *                   attempt:
 *                     type: integer
 *                   raw:
 *                     type: string
 *                   error:
 *                     type: string
 *             finalOwnCart:
 *               type: array
 *               items:
 *                 $ref: '#/components/schemas/AiOrderingEvalCartLine'
 *             expectedFinalCart:
 *               type: array
 *               description: The cart the goal expects, option defaults filled in. Absent when the goal does not say.
 *               items:
 *                 type: object
 *                 required: [productId, quantity, optionIds]
 *                 properties:
 *                   productId:
 *                     type: string
 *                   quantity:
 *                     type: integer
 *                   optionIds:
 *                     type: array
 *                     items:
 *                       type: string
 *             trace:
 *               type: array
 *               items:
 *                 type: object
 *                 required: [turnNumber, run, calls]
 *                 properties:
 *                   turnNumber:
 *                     type: integer
 *                   run:
 *                     type: string
 *                     enum: [send, decide]
 *                   calls:
 *                     type: array
 *                     items:
 *                       type: object
 *                       required: [callNumber, toolNames, messages]
 *                       properties:
 *                         callNumber:
 *                           type: integer
 *                         toolNames:
 *                           type: array
 *                           items:
 *                             type: string
 *                         messages:
 *                           type: array
 *                           items:
 *                             $ref: '#/components/schemas/AiOrderingEvalTraceMessage'
 *                         output:
 *                           $ref: '#/components/schemas/AiOrderingEvalTraceMessage'
 *                         error:
 *                           type: string
 *             simulatorTrace:
 *               type: array
 *               description: >-
 *                 The simulated guest's own model calls per turn. A message
 *                 with `ref: brief` stands for the conversation's `brief`.
 *               items:
 *                 type: object
 *                 required: [turnNumber, calls]
 *                 properties:
 *                   turnNumber:
 *                     type: integer
 *                   calls:
 *                     type: array
 *                     items:
 *                       type: object
 *                       required: [callNumber, messages]
 *                       properties:
 *                         callNumber:
 *                           type: integer
 *                         messages:
 *                           type: array
 *                           items:
 *                             $ref: '#/components/schemas/AiOrderingEvalGuestTraceMessage'
 *                         output:
 *                           $ref: '#/components/schemas/AiOrderingEvalGuestTraceMessage'
 *                         error:
 *                           type: string
 *     AiOrderingEvalRunSuccessResponse:
 *       type: object
 *       required: [status, data]
 *       properties:
 *         status:
 *           type: string
 *           enum: [success]
 *         data:
 *           type: object
 *           required: [run]
 *           properties:
 *             run:
 *               $ref: '#/components/schemas/AiOrderingEvalRunSummary'
 *     AiOrderingEvalRunListSuccessResponse:
 *       type: object
 *       required: [status, data]
 *       properties:
 *         status:
 *           type: string
 *           enum: [success]
 *         data:
 *           type: object
 *           required: [runs, total, page, pageSize]
 *           properties:
 *             runs:
 *               type: array
 *               items:
 *                 $ref: '#/components/schemas/AiOrderingEvalRunSummary'
 *             total:
 *               type: integer
 *             page:
 *               type: integer
 *             pageSize:
 *               type: integer
 *     AiOrderingEvalRunDetailSuccessResponse:
 *       type: object
 *       required: [status, data]
 *       properties:
 *         status:
 *           type: string
 *           enum: [success]
 *         data:
 *           type: object
 *           required: [run]
 *           properties:
 *             run:
 *               allOf:
 *                 - $ref: '#/components/schemas/AiOrderingEvalRunSummary'
 *                 - type: object
 *                   required: [goals, menu, promptPreludes, conversations, grading, problemTypes]
 *                   properties:
 *                     grading:
 *                       $ref: '#/components/schemas/AiOrderingEvalRunGrading'
 *                     problemTypes:
 *                       type: array
 *                       items:
 *                         type: object
 *                         required: [id, name, countedPer, hasLevels]
 *                         properties:
 *                           id:
 *                             type: string
 *                           name:
 *                             type: string
 *                           countedPer:
 *                             type: string
 *                             enum: [product, kind, conversation]
 *                           hasLevels:
 *                             type: boolean
 *                     goals:
 *                       type: array
 *                       items:
 *                         $ref: '#/components/schemas/AiOrderingEvalGoal'
 *                     menu:
 *                       $ref: '#/components/schemas/AiOrderingEvalMenu'
 *                     promptPreludes:
 *                       type: array
 *                       items:
 *                         $ref: '#/components/schemas/AiOrderingPromptPrelude'
 *                     conversations:
 *                       type: array
 *                       items:
 *                         $ref: '#/components/schemas/AiOrderingEvalConversationSummary'
 *     AiOrderingEvalConversationSuccessResponse:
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
 *               $ref: '#/components/schemas/AiOrderingEvalConversationDetail'
 *     AiOrderingEvalProblem:
 *       type: object
 *       required: [type, who, firstTurn, lastTurn, reason]
 *       properties:
 *         type:
 *           type: string
 *           enum: [going_in_circles, wrong_action, misleading_statement, wording, forgets_role]
 *         level:
 *           type: string
 *           enum: [small, medium, large]
 *           description: Only for a type with levels.
 *         who:
 *           type: string
 *           enum: [assistant, guest]
 *         firstTurn:
 *           type: integer
 *         lastTurn:
 *           type: integer
 *         reason:
 *           type: string
 *         subject:
 *           type: string
 *           description: A product id (or `none`) for a type counted per product, a short label for one counted per kind.
 *     AiOrderingEvalGraderTranscript:
 *       type: object
 *       required: [instructions, input, answers]
 *       properties:
 *         instructions:
 *           type: string
 *         input:
 *           type: string
 *         answers:
 *           type: array
 *           items:
 *             type: string
 *     AiOrderingEvalScoredProblem:
 *       allOf:
 *         - $ref: '#/components/schemas/AiOrderingEvalProblem'
 *         - type: object
 *           required: [points]
 *           properties:
 *             points:
 *               type: integer
 *               description: What this entry takes off the assistant. 0 for the guest's and for a repeat.
 *     AiOrderingEvalGuestIssue:
 *       type: object
 *       required: [type, step, reason]
 *       properties:
 *         type:
 *           type: string
 *           enum: [missed, poor]
 *           description: Off the goal, or handled poorly.
 *         step:
 *           type: integer
 *           nullable: true
 *           description: The step's number in the goal; null when it belongs to none.
 *         stepKind:
 *           type: string
 *           enum: [order, landmine, question, end]
 *           description: Present when `step` is a number.
 *         ruleName:
 *           type: string
 *           description: The one-off task's rule, when it is known.
 *         reason:
 *           type: string
 *           maxLength: 500
 *     AiOrderingEvalConversationGrading:
 *       type: object
 *       required: [status, changed]
 *       properties:
 *         status:
 *           type: string
 *           enum: [graded, failed, not_graded, skipped]
 *         score:
 *           type: integer
 *         guestValid:
 *           type: boolean
 *           description: False when the guest caused the final cart to differ from its goal. The admin's word, else the model's; absent when neither has said.
 *         guestIssues:
 *           type: array
 *           description: One conversation's read only. What the grading model found the guest did badly, whether valid or not; `modelResult` carries the same field. Absent on an admin's result and on results stored with `guestReason`.
 *           items:
 *             $ref: '#/components/schemas/AiOrderingEvalGuestIssue'
 *         guestReason:
 *           type: string
 *           description: One conversation's read only. On results stored before `guestIssues`, why `guestValid` is false; `modelResult` carries the same field.
 *         changed:
 *           type: boolean
 *           description: The result shown is the admin's.
 *         error:
 *           type: string
 *         problems:
 *           type: array
 *           description: One conversation's read only. The problems of the result in use.
 *           items:
 *             $ref: '#/components/schemas/AiOrderingEvalScoredProblem'
 *         modelResult:
 *           type: object
 *           description: One conversation's read only. The model's latest result.
 *           properties:
 *             guestValid:
 *               type: boolean
 *               description: Absent when the guest was not graded.
 *             guestIssues:
 *               type: array
 *               items:
 *                 $ref: '#/components/schemas/AiOrderingEvalGuestIssue'
 *             guestReason:
 *               type: string
 *             score:
 *               type: integer
 *             problems:
 *               type: array
 *               items:
 *                 $ref: '#/components/schemas/AiOrderingEvalScoredProblem'
 *             model:
 *               $ref: '#/components/schemas/AiOrderingEvalModelChoice'
 *             graderVersion:
 *               type: string
 *               description: Absent on results stored before graders had a version.
 *             gradedAt:
 *               type: string
 *               format: date-time
 *             usage:
 *               type: object
 *               description: The tokens and approximate cost of the calls that made the result.
 *             comparable:
 *               type: boolean
 *     AiOrderingEvalRunGrading:
 *       type: object
 *       required: [status, total, done, failed, averageScore, changedCount, notComparable, graderVersions]
 *       properties:
 *         status:
 *           type: string
 *           enum: [not_graded, running, finished, failed, interrupted]
 *         total:
 *           type: integer
 *         done:
 *           type: integer
 *         failed:
 *           type: integer
 *         averageScore:
 *           type: number
 *           nullable: true
 *           description: Over every graded conversation, whatever is said of its guest.
 *         changedCount:
 *           type: integer
 *         agreement:
 *           type: object
 *           description: Of the changed conversations, how many the model's latest (`now`) and previous (`last`) results agree with.
 *           properties:
 *             now:
 *               type: object
 *               properties:
 *                 agreed:
 *                   type: integer
 *                 compared:
 *                   type: integer
 *             last:
 *               type: object
 *               properties:
 *                 agreed:
 *                   type: integer
 *                 compared:
 *                   type: integer
 *         notComparable:
 *           type: boolean
 *           description: Some model result was made by another grader version, model or standard than today's, or has no grader version.
 *         graderVersions:
 *           type: array
 *           description: The grader versions of the model's latest results, each once; null for results stored without one.
 *           items:
 *             type: string
 *             nullable: true
 *         model:
 *           $ref: '#/components/schemas/AiOrderingEvalModelChoice'
 *         usage:
 *           type: object
 *           description: The latest grading pass's tokens and approximate cost.
 */

/**
 * @openapi
 * /v1/admin/ai-ordering/eval-runs:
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
 *               pickMode:
 *                 type: string
 *                 enum: [alternate, click, talk]
 *                 default: alternate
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
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/AiOrderingEvalRunSuccessResponse'
 *       400:
 *         description: >-
 *           `VALIDATION_ERROR` for an invalid body, or
 *           `AI_ORDERING_EVAL_MODEL_UNAVAILABLE` for a model with no configured
 *           route
 *         content:
 *           application/json:
 *             schema:
 *               anyOf:
 *                 - $ref: '#/components/schemas/ValidationErrorResponse'
 *                 - $ref: '#/components/schemas/ErrorResponse'
 *             examples:
 *               validationError:
 *                 value:
 *                   status: error
 *                   statusCode: 400
 *                   code: VALIDATION_ERROR
 *                   message: Invalid request body
 *                   details:
 *                     - path: goals
 *                       message: "Too small: expected array to have >=1 items"
 *               assistantModelUnavailable:
 *                 value:
 *                   status: error
 *                   statusCode: 400
 *                   code: AI_ORDERING_EVAL_MODEL_UNAVAILABLE
 *                   message: The assistant has no configured route for gemini/gemini-model
 *               simulatorModelUnavailable:
 *                 value:
 *                   status: error
 *                   statusCode: 400
 *                   code: AI_ORDERING_EVAL_MODEL_UNAVAILABLE
 *                   message: The simulated guest has no configured route for gemini/gemini-model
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
  StartAiOrderingEvalRunSuccessResponse,
  StartAiOrderingEvalRunRequest
>('/', validate(startAiOrderingEvalRunRequestSchema), async (req, res) => {
  const run = await aiOrderingEvalRunService.startRun(req.body, req.user!.id);

  res.status(202).json({ status: 'success', data: { run } });
});

/**
 * @openapi
 * /v1/admin/ai-ordering/eval-runs:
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
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/AiOrderingEvalRunListSuccessResponse'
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
 * /v1/admin/ai-ordering/eval-runs/{runId}:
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
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/AiOrderingEvalRunDetailSuccessResponse'
 *       400:
 *         description: "`VALIDATION_ERROR`: invalid `runId`"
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
 *                     - path: runId
 *                       message: "Too big: expected string to have <=120 characters"
 *       401:
 *         $ref: '#/components/responses/AdminUnauthorized'
 *       403:
 *         $ref: '#/components/responses/AdminForbidden'
 *       404:
 *         description: "`AI_ORDERING_EVAL_RUN_NOT_FOUND`"
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *             examples:
 *               runNotFound:
 *                 value:
 *                   status: error
 *                   statusCode: 404
 *                   code: AI_ORDERING_EVAL_RUN_NOT_FOUND
 *                   message: Eval run not found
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
 * /v1/admin/ai-ordering/eval-runs/{runId}/cancel:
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
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/AiOrderingEvalRunSuccessResponse'
 *       400:
 *         description: "`VALIDATION_ERROR`: invalid `runId`"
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
 *                     - path: runId
 *                       message: "Too big: expected string to have <=120 characters"
 *       401:
 *         $ref: '#/components/responses/AdminUnauthorized'
 *       403:
 *         $ref: '#/components/responses/AdminForbidden'
 *       404:
 *         description: "`AI_ORDERING_EVAL_RUN_NOT_FOUND`"
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *             examples:
 *               runNotFound:
 *                 value:
 *                   status: error
 *                   statusCode: 404
 *                   code: AI_ORDERING_EVAL_RUN_NOT_FOUND
 *                   message: Eval run not found
 *       409:
 *         description: "`AI_ORDERING_EVAL_RUN_NOT_ACTIVE`: the run has already stopped"
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *             examples:
 *               runNotActive:
 *                 value:
 *                   status: error
 *                   statusCode: 409
 *                   code: AI_ORDERING_EVAL_RUN_NOT_ACTIVE
 *                   message: The eval run has already stopped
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
 * /v1/admin/ai-ordering/eval-runs/{runId}/rerun:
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
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/AiOrderingEvalRunSuccessResponse'
 *       400:
 *         description: >-
 *           `VALIDATION_ERROR` for an invalid `runId`, or
 *           `AI_ORDERING_EVAL_MODEL_UNAVAILABLE` when a model of the old run has
 *           no configured route now
 *         content:
 *           application/json:
 *             schema:
 *               anyOf:
 *                 - $ref: '#/components/schemas/ValidationErrorResponse'
 *                 - $ref: '#/components/schemas/ErrorResponse'
 *             examples:
 *               validationError:
 *                 value:
 *                   status: error
 *                   statusCode: 400
 *                   code: VALIDATION_ERROR
 *                   message: Invalid request body
 *                   details:
 *                     - path: runId
 *                       message: "Too big: expected string to have <=120 characters"
 *               assistantModelUnavailable:
 *                 value:
 *                   status: error
 *                   statusCode: 400
 *                   code: AI_ORDERING_EVAL_MODEL_UNAVAILABLE
 *                   message: The assistant has no configured route for gemini/gemini-model
 *               simulatorModelUnavailable:
 *                 value:
 *                   status: error
 *                   statusCode: 400
 *                   code: AI_ORDERING_EVAL_MODEL_UNAVAILABLE
 *                   message: The simulated guest has no configured route for gemini/gemini-model
 *       401:
 *         $ref: '#/components/responses/AdminUnauthorized'
 *       403:
 *         $ref: '#/components/responses/AdminForbidden'
 *       404:
 *         description: >-
 *           `AI_ORDERING_EVAL_RUN_NOT_FOUND`, or `STORE_NOT_FOUND` when its
 *           store is gone or no longer active
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *             examples:
 *               runNotFound:
 *                 value:
 *                   status: error
 *                   statusCode: 404
 *                   code: AI_ORDERING_EVAL_RUN_NOT_FOUND
 *                   message: Eval run not found
 *               storeNotFound:
 *                 value:
 *                   status: error
 *                   statusCode: 404
 *                   code: STORE_NOT_FOUND
 *                   message: Store not found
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
 * /v1/admin/ai-ordering/eval-runs/{runId}/conversations/{conversationId}:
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
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/AiOrderingEvalConversationSuccessResponse'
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
 *         description: "`AI_ORDERING_EVAL_CONVERSATION_NOT_FOUND`: no such conversation in this run"
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *             examples:
 *               conversationNotFound:
 *                 value:
 *                   status: error
 *                   statusCode: 404
 *                   code: AI_ORDERING_EVAL_CONVERSATION_NOT_FOUND
 *                   message: Eval conversation not found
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

/**
 * @openapi
 * /v1/admin/ai-ordering/eval-runs/{runId}/grading:
 *   post:
 *     tags:
 *       - Admin / AI Ordering
 *     summary: Grade every finished conversation of an ended run with a model
 *     description: >-
 *       Works in the background, one conversation at a time; read the run for
 *       progress. Grading again replaces the model's results and leaves the
 *       admin's. Conversations that did not finish are skipped.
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
 *         description: The grading, accepted and running
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               required: [status, data]
 *               properties:
 *                 status:
 *                   type: string
 *                   enum: [success]
 *                 data:
 *                   type: object
 *                   required: [grading]
 *                   properties:
 *                     grading:
 *                       $ref: '#/components/schemas/AiOrderingEvalRunGrading'
 *       400:
 *         description: "`VALIDATION_ERROR`, or `AI_ORDERING_EVAL_MODEL_UNAVAILABLE` when the grading model has no configured route"
 *         content:
 *           application/json:
 *             schema:
 *               anyOf:
 *                 - $ref: '#/components/schemas/ValidationErrorResponse'
 *                 - $ref: '#/components/schemas/ErrorResponse'
 *             examples:
 *               validationError:
 *                 value:
 *                   status: error
 *                   statusCode: 400
 *                   code: VALIDATION_ERROR
 *                   message: Invalid request body
 *                   details:
 *                     - path: runId
 *                       message: "Too big: expected string to have <=120 characters"
 *               modelUnavailable:
 *                 value:
 *                   status: error
 *                   statusCode: 400
 *                   code: AI_ORDERING_EVAL_MODEL_UNAVAILABLE
 *                   message: The grading model has no configured route for bedrock-mantle/openai.gpt-oss-120b
 *       401:
 *         $ref: '#/components/responses/AdminUnauthorized'
 *       403:
 *         $ref: '#/components/responses/AdminForbidden'
 *       404:
 *         description: "`AI_ORDERING_EVAL_RUN_NOT_FOUND`"
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *             examples:
 *               runNotFound:
 *                 value:
 *                   status: error
 *                   statusCode: 404
 *                   code: AI_ORDERING_EVAL_RUN_NOT_FOUND
 *                   message: Eval run not found
 *       409:
 *         description: >-
 *           `AI_ORDERING_EVAL_RUN_NOT_ENDED`,
 *           `AI_ORDERING_EVAL_GRADING_ACTIVE`, or
 *           `AI_ORDERING_EVAL_CONVERSATION_NOT_GRADEABLE` when no conversation
 *           can be graded
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *             examples:
 *               runNotEnded:
 *                 value:
 *                   status: error
 *                   statusCode: 409
 *                   code: AI_ORDERING_EVAL_RUN_NOT_ENDED
 *                   message: The eval run has not ended
 *               gradingActive:
 *                 value:
 *                   status: error
 *                   statusCode: 409
 *                   code: AI_ORDERING_EVAL_GRADING_ACTIVE
 *                   message: The eval run is already being graded
 *               nothingToGrade:
 *                 value:
 *                   status: error
 *                   statusCode: 409
 *                   code: AI_ORDERING_EVAL_CONVERSATION_NOT_GRADEABLE
 *                   message: The eval run has no conversation to grade
 */
router.post<AiOrderingEvalRunParams, StartAiOrderingEvalGradingSuccessResponse>(
  '/:runId/grading',
  validate(aiOrderingEvalRunParamsSchema, 'params'),
  async (req, res) => {
    const grading = await aiOrderingEvalGradingService.startGrading(
      req.params.runId,
    );

    res.status(202).json({ status: 'success', data: { grading } });
  },
);

/**
 * @openapi
 * /v1/admin/ai-ordering/eval-runs/{runId}/conversations/{conversationId}/grading:
 *   put:
 *     tags:
 *       - Admin / AI Ordering
 *     summary: Save the admin's result for one conversation
 *     description: >-
 *       The whole problem list and whether the guest is valid. It is used in
 *       place of the model's result, and grading again leaves it.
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
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [problems]
 *             properties:
 *               guestValid:
 *                 type: boolean
 *                 description: False when the guest caused the final cart to differ from its goal. Left out, the admin says nothing of it.
 *               problems:
 *                 type: array
 *                 maxItems: 100
 *                 items:
 *                   $ref: '#/components/schemas/AiOrderingEvalProblem'
 *     responses:
 *       200:
 *         description: The conversation with the saved result
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/AiOrderingEvalConversationSuccessResponse'
 *       400:
 *         description: "`VALIDATION_ERROR`, or `AI_ORDERING_EVAL_GRADE_INVALID` for a problem that does not fit its type"
 *         content:
 *           application/json:
 *             schema:
 *               anyOf:
 *                 - $ref: '#/components/schemas/ValidationErrorResponse'
 *                 - $ref: '#/components/schemas/ErrorResponse'
 *             examples:
 *               validationError:
 *                 value:
 *                   status: error
 *                   statusCode: 400
 *                   code: VALIDATION_ERROR
 *                   message: Invalid request body
 *                   details:
 *                     - path: problems.0.lastTurn
 *                       message: lastTurn must not be before firstTurn.
 *               gradeInvalid:
 *                 value:
 *                   status: error
 *                   statusCode: 400
 *                   code: AI_ORDERING_EVAL_GRADE_INVALID
 *                   message: A wording problem has no level
 *       401:
 *         $ref: '#/components/responses/AdminUnauthorized'
 *       403:
 *         $ref: '#/components/responses/AdminForbidden'
 *       404:
 *         description: "`AI_ORDERING_EVAL_RUN_NOT_FOUND` or `AI_ORDERING_EVAL_CONVERSATION_NOT_FOUND`"
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *             examples:
 *               runNotFound:
 *                 value:
 *                   status: error
 *                   statusCode: 404
 *                   code: AI_ORDERING_EVAL_RUN_NOT_FOUND
 *                   message: Eval run not found
 *               conversationNotFound:
 *                 value:
 *                   status: error
 *                   statusCode: 404
 *                   code: AI_ORDERING_EVAL_CONVERSATION_NOT_FOUND
 *                   message: Eval conversation not found
 *       409:
 *         description: "`AI_ORDERING_EVAL_CONVERSATION_NOT_GRADEABLE`: it did not finish"
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *             examples:
 *               notGradeable:
 *                 value:
 *                   status: error
 *                   statusCode: 409
 *                   code: AI_ORDERING_EVAL_CONVERSATION_NOT_GRADEABLE
 *                   message: The conversation did not finish, so it is not graded
 *   delete:
 *     tags:
 *       - Admin / AI Ordering
 *     summary: Go back to the model's result
 *     description: Removes the admin's result. Harmless when there is none.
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
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/AiOrderingEvalConversationSuccessResponse'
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
 *         description: "`AI_ORDERING_EVAL_CONVERSATION_NOT_FOUND`"
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *             examples:
 *               conversationNotFound:
 *                 value:
 *                   status: error
 *                   statusCode: 404
 *                   code: AI_ORDERING_EVAL_CONVERSATION_NOT_FOUND
 *                   message: Eval conversation not found
 *       409:
 *         description: "`AI_ORDERING_EVAL_CONVERSATION_NOT_GRADEABLE`: it did not finish"
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *             examples:
 *               notGradeable:
 *                 value:
 *                   status: error
 *                   statusCode: 409
 *                   code: AI_ORDERING_EVAL_CONVERSATION_NOT_GRADEABLE
 *                   message: The conversation did not finish, so it is not graded
 */
router.put<
  AiOrderingEvalConversationParams,
  GetAiOrderingEvalConversationSuccessResponse,
  SaveAiOrderingEvalGradeRequest
>(
  '/:runId/conversations/:conversationId/grading',
  validate(aiOrderingEvalConversationParamsSchema, 'params'),
  validate(saveAiOrderingEvalGradeRequestSchema),
  async (req, res) => {
    const { runId, conversationId } = req.params;

    await aiOrderingEvalGradingService.saveAdminGrade(
      runId,
      conversationId,
      req.body,
      req.user!.id,
    );
    const conversation = await aiOrderingEvalRunService.getConversation(
      runId,
      conversationId,
    );

    res.json({ status: 'success', data: { conversation } });
  },
);

router.delete<
  AiOrderingEvalConversationParams,
  GetAiOrderingEvalConversationSuccessResponse
>(
  '/:runId/conversations/:conversationId/grading',
  validate(aiOrderingEvalConversationParamsSchema, 'params'),
  async (req, res) => {
    const { runId, conversationId } = req.params;

    await aiOrderingEvalGradingService.clearAdminGrade(runId, conversationId);
    const conversation = await aiOrderingEvalRunService.getConversation(
      runId,
      conversationId,
    );

    res.json({ status: 'success', data: { conversation } });
  },
);

export default router;
