import { tDefault } from '@/app/i18n';
import {
  saveAiOrderingEvalGroupRequestSchema,
  saveAiOrderingEvalRuleRequestSchema,
} from '@/models/aiOrderingEval';
import { adminAiOrderingEvalService } from '@/services/adminAiOrderingEval.service';
import {
  getEvalGroupNamesInUse,
  mapAdminApiError,
  toAdminFailure,
  type AdminCommandFailure,
} from '@/services/utils/adminApiError';

import type {
  SaveAiOrderingEvalGroupRequest,
  SaveAiOrderingEvalRuleRequest,
} from '@/models/aiOrderingEval';

export type EvalLibraryFieldErrors = Partial<
  Record<'name' | 'text' | 'min' | 'max' | 'ruleIds' | 'storeId', string>
>;

export type EvalLibraryMutationResult =
  | { status: 'saved' }
  | (AdminCommandFailure & { fieldErrors?: EvalLibraryFieldErrors });

export type EvalLibraryMutationCommands = {
  saveRule(
    request: SaveAiOrderingEvalRuleRequest,
    ruleId?: string,
  ): Promise<EvalLibraryMutationResult>;
  deleteRule(ruleId: string): Promise<EvalLibraryMutationResult>;
  saveGroup(
    request: SaveAiOrderingEvalGroupRequest,
    groupId?: string,
  ): Promise<EvalLibraryMutationResult>;
  deleteGroup(groupId: string): Promise<EvalLibraryMutationResult>;
};

const FIELD_MESSAGES: Record<
  keyof EvalLibraryFieldErrors,
  { key: string; fallback: string }
> = {
  name: {
    key: 'admin.aiOrderingEval.form.nameInvalid',
    fallback: 'Enter a name of up to 120 characters.',
  },
  text: {
    key: 'admin.aiOrderingEval.form.textInvalid',
    fallback: 'Enter a sentence of up to 500 characters.',
  },
  min: {
    key: 'admin.aiOrderingEval.form.minInvalid',
    fallback: 'Enter a whole number from 1 to 25.',
  },
  max: {
    key: 'admin.aiOrderingEval.form.maxInvalid',
    fallback: 'Enter a whole number up to 25, not below "at least".',
  },
  ruleIds: {
    key: 'admin.aiOrderingEval.form.rulesInvalid',
    fallback: 'Choose 1 to 50 rules.',
  },
  storeId: {
    key: 'admin.aiOrderingEval.form.storeInvalid',
    fallback: 'Choose a store.',
  },
};

function invalid(issues: { path: PropertyKey[] }[]) {
  const fieldErrors: EvalLibraryFieldErrors = {};

  for (const { path } of issues) {
    const field = path.findLast(
      (part): part is keyof EvalLibraryFieldErrors =>
        typeof part === 'string' && part in FIELD_MESSAGES,
    );

    if (field) {
      fieldErrors[field] = tDefault(
        FIELD_MESSAGES[field].key,
        FIELD_MESSAGES[field].fallback,
      );
    }
  }

  return { ...toAdminFailure('invalid'), fieldErrors };
}

async function save(
  write: () => Promise<unknown>,
): Promise<EvalLibraryMutationResult> {
  try {
    await write();
    return { status: 'saved' };
  } catch (error) {
    const failure = mapAdminApiError(error);
    const groups =
      failure.reason === 'rule-in-use' ? getEvalGroupNamesInUse(error) : [];

    return groups.length
      ? {
          ...failure,
          message: tDefault(
            'admin.aiOrderingEval.library.ruleInUse',
            'These groups still use the rule: {{groups}}. Remove it from them first.',
            { groups: groups.join(', ') },
          ),
        }
      : failure;
  }
}

export function createEvalLibraryMutationCommands(): EvalLibraryMutationCommands {
  return {
    async saveRule(request, ruleId) {
      const parsed = saveAiOrderingEvalRuleRequestSchema.safeParse(request);

      return parsed.success
        ? save(() => adminAiOrderingEvalService.saveRule(parsed.data, ruleId))
        : invalid(parsed.error.issues);
    },

    async deleteRule(ruleId) {
      return save(() => adminAiOrderingEvalService.deleteRule(ruleId));
    },

    async saveGroup(request, groupId) {
      const parsed = saveAiOrderingEvalGroupRequestSchema.safeParse(request);

      return parsed.success
        ? save(() => adminAiOrderingEvalService.saveGroup(parsed.data, groupId))
        : invalid(parsed.error.issues);
    },

    async deleteGroup(groupId) {
      return save(() => adminAiOrderingEvalService.deleteGroup(groupId));
    },
  };
}
