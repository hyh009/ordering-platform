/**
 * @openapi
 * components:
 *   securitySchemes:
 *     bearerAuth:
 *       type: http
 *       scheme: bearer
 *       bearerFormat: JWT
 *       description: The access token returned by login, register or refresh.
 *   schemas:
 *     ErrorResponse:
 *       type: object
 *       required:
 *         - status
 *         - statusCode
 *         - message
 *       properties:
 *         status:
 *           type: string
 *           enum:
 *             - error
 *         statusCode:
 *           type: integer
 *         code:
 *           type: string
 *           description: Stable application error code. Branch on this, not on `message`.
 *         message:
 *           type: string
 *         details:
 *           description: Extra structured information. Its shape depends on `code`.
 *     ValidationErrorDetail:
 *       type: object
 *       required:
 *         - path
 *         - message
 *       properties:
 *         path:
 *           type: string
 *           description: Dot-joined path of the rejected field.
 *         message:
 *           type: string
 *     ValidationErrorResponse:
 *       allOf:
 *         - $ref: '#/components/schemas/ErrorResponse'
 *         - type: object
 *           required:
 *             - code
 *             - details
 *           properties:
 *             code:
 *               type: string
 *               enum:
 *                 - VALIDATION_ERROR
 *             details:
 *               type: array
 *               items:
 *                 $ref: '#/components/schemas/ValidationErrorDetail'
 *     AiOrderingEvalModelChoice:
 *       type: object
 *       required: [provider, model]
 *       properties:
 *         provider:
 *           type: string
 *           example: gemini
 *         model:
 *           type: string
 */
