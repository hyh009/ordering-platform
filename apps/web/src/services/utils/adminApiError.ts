import { isApiError } from '@/api/apiError';
import { tDefault } from '@/app/i18n';
import { classifyApiError } from './classifyApiError';

import type { ErrorCode } from '@repo/shared';

export type AdminCommandFailureReason =
  | 'already-exists'
  | 'forbidden'
  | 'group-other-store'
  | 'group-rule-unknown'
  | 'grading-active'
  | 'invalid'
  | 'model-unavailable'
  | 'network'
  | 'not-found'
  | 'not-gradeable'
  | 'read-only'
  | 'rule-in-use'
  | 'run-not-active'
  | 'run-not-ended'
  | 'server'
  | 'unknown'
  | 'user-disabled';

export type AdminCommandFailure = {
  status: 'failed';
  message: string;
  reason: AdminCommandFailureReason;
};

// Table 1: backend code -> reason. Each code is classified exactly once here.
// Codes not listed fall back to shared infrastructure classification.
const ADMIN_CODE_REASON: Partial<Record<ErrorCode, AdminCommandFailureReason>> = {
  ALLERGEN_ALREADY_EXISTS: 'already-exists',
  DIETARY_MARKER_ALREADY_EXISTS: 'already-exists',
  ORGANIZATION_MEMBERSHIP_ALREADY_EXISTS: 'already-exists',
  USER_ALREADY_EXISTS: 'already-exists',
  ALLERGEN_NOT_FOUND: 'not-found',
  DIETARY_MARKER_NOT_FOUND: 'not-found',
  ORGANIZATION_NOT_FOUND: 'not-found',
  ORGANIZATION_MEMBERSHIP_NOT_FOUND: 'not-found',
  USER_NOT_FOUND: 'not-found',
  STORE_NOT_FOUND: 'not-found',
  AI_ORDERING_EVAL_RUN_NOT_FOUND: 'not-found',
  AI_ORDERING_EVAL_CONVERSATION_NOT_FOUND: 'not-found',
  AI_ORDERING_EVAL_RULE_NOT_FOUND: 'not-found',
  AI_ORDERING_EVAL_GROUP_NOT_FOUND: 'not-found',
  AI_ORDERING_EVAL_RUN_NOT_ACTIVE: 'run-not-active',
  AI_ORDERING_EVAL_RUN_NOT_ENDED: 'run-not-ended',
  AI_ORDERING_EVAL_GRADING_ACTIVE: 'grading-active',
  AI_ORDERING_EVAL_CONVERSATION_NOT_GRADEABLE: 'not-gradeable',
  AI_ORDERING_EVAL_GRADE_INVALID: 'invalid',
  AI_ORDERING_EVAL_MODEL_UNAVAILABLE: 'model-unavailable',
  AI_ORDERING_EVAL_BUILT_IN_READ_ONLY: 'read-only',
  AI_ORDERING_EVAL_RULE_IN_USE: 'rule-in-use',
  AI_ORDERING_EVAL_GROUP_RULE_UNKNOWN: 'group-rule-unknown',
  AI_ORDERING_EVAL_GROUP_OTHER_STORE: 'group-other-store',
  VALIDATION_ERROR: 'invalid',
  USER_DISABLED: 'user-disabled',
  FORBIDDEN: 'forbidden',
};

// Table 2: reason -> message. Exhaustive over every reason the mapper can
// produce, so one reason resolves to exactly one message.
const ADMIN_MESSAGES: Record<AdminCommandFailureReason, { key: string; fallback: string }> = {
  'already-exists': {
    key: 'admin.errors.keyAlreadyExists',
    fallback: 'A record with this key already exists.',
  },
  'not-found': {
    key: 'admin.errors.notFound',
    fallback: 'This record was not found.',
  },
  invalid: {
    key: 'admin.errors.invalidInput',
    fallback: 'Invalid input. Check your details and try again.',
  },
  forbidden: {
    key: 'admin.errors.forbidden',
    fallback: 'Your account cannot access this admin area.',
  },
  'user-disabled': {
    key: 'admin.errors.userDisabled',
    fallback: 'This user is disabled and cannot be added.',
  },
  'run-not-active': {
    key: 'admin.errors.evalRunNotActive',
    fallback: 'This eval run has already stopped.',
  },
  'grading-active': {
    key: 'admin.errors.evalGradingActive',
    fallback: 'This run is already being graded.',
  },
  'run-not-ended': {
    key: 'admin.errors.evalRunNotEnded',
    fallback: 'This eval run has not ended yet.',
  },
  'not-gradeable': {
    key: 'admin.errors.evalNotGradeable',
    fallback: 'There is no finished conversation to grade.',
  },
  'model-unavailable': {
    key: 'admin.errors.evalModelUnavailable',
    fallback: 'The server has no configured route for this model.',
  },
  'read-only': {
    key: 'admin.errors.evalBuiltInReadOnly',
    fallback: 'Built-in rules and groups cannot be changed.',
  },
  'rule-in-use': {
    key: 'admin.errors.evalRuleInUse',
    fallback: 'A group still uses this rule.',
  },
  'group-rule-unknown': {
    key: 'admin.errors.evalGroupRuleUnknown',
    fallback: 'A chosen rule no longer exists. Reload the page.',
  },
  'group-other-store': {
    key: 'admin.errors.evalGroupOtherStore',
    fallback: 'A chosen group belongs to another store.',
  },
  network: {
    key: 'common.errors.checkApiServer',
    fallback: 'Connection problem. Check your network and try again.',
  },
  server: {
    key: 'common.errors.apiServerUnavailable',
    fallback: 'The service is temporarily unavailable. Please try again later.',
  },
  unknown: {
    key: 'common.errors.tryAgainLater',
    fallback: 'Try again in a moment.',
  },
};

export function mapAdminApiError(error: unknown): AdminCommandFailure {
  let reason: AdminCommandFailureReason = classifyApiError(error, ADMIN_CODE_REASON);

  // Preserve prior behavior: 403 status without a mapped code is still forbidden.
  if (reason === 'unknown' && isApiError(error) && error.statusCode === 403) {
    reason = 'forbidden';
  }

  return toAdminFailure(reason);
}

/** The failure for a reason found without an API error, with its message. */
export function toAdminFailure(
  reason: AdminCommandFailureReason,
): AdminCommandFailure {
  const message = ADMIN_MESSAGES[reason];

  return {
    status: 'failed',
    reason,
    message: tDefault(message.key, message.fallback),
  };
}

/** The groups a refused eval rule delete names in its details. */
export function getEvalGroupNamesInUse(error: unknown): string[] {
  if (!isApiError(error)) return [];

  const groups = (error.details as { groups?: unknown } | undefined)?.groups;

  if (!Array.isArray(groups)) return [];

  return groups.flatMap((group: unknown) => {
    const name = (group as { name?: unknown } | null)?.name;

    return typeof name === 'string' ? [name] : [];
  });
}
