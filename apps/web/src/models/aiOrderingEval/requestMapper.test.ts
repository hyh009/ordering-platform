import { describe, expect, it } from 'vitest';

import { toEvalGroupFormValues, toEvalRuleFormValues } from './formMapper';
import {
  toEvalGradeRequest,
  keepSharedEvalGroupIds,
  toGenerateEvalGoalsRequest,
  toSaveEvalGroupRequest,
  toSaveEvalRuleRequest,
} from './requestMapper';

import type { EvalGroup } from './types';

const group = (id: string, storeId?: string): EvalGroup => ({
  id,
  name: id,
  ruleIds: [],
  builtIn: false,
  ...(storeId ? { storeId } : {}),
});

describe('the eval form mappers', () => {
  it('keeps an empty count from reading as a number', () => {
    const request = toGenerateEvalGoalsRequest({
      storeId: 's',
      count: ' ',
      includeSoldOut: true,
      groupIds: ['orders'],
    });

    expect(request.count).toBeNaN();
  });

  it('drops the ticks of one-store groups when the store changes', () => {
    expect(
      keepSharedEvalGroupIds(
        ['orders', 'mine', 'shared'],
        [group('orders'), group('shared'), group('mine', 'store-1')],
      ),
    ).toEqual(['orders', 'shared']);
  });

  it('round-trips a custom rule and refuses the other kinds', () => {
    const action = {
      kind: 'instruction' as const,
      text: 'ask',
      needsOptions: true,
    };
    const values = toEvalRuleFormValues({ name: 'n', action });

    expect(values && toSaveEvalRuleRequest(values)).toEqual({
      name: 'n',
      action,
    });
    expect(
      toEvalRuleFormValues({ name: 'n', action: { kind: 'plain' } }),
    ).toBeNull();
  });

  it('sends a store only for a one-store group', () => {
    const values = {
      name: 'g',
      ruleIds: ['complete'],
      organizationId: '',
      storeId: 'store-1',
    };

    expect(toSaveEvalGroupRequest({ ...values, scope: 'shared' })).toEqual({
      name: 'g',
      ruleIds: ['complete'],
    });
    expect(toSaveEvalGroupRequest({ ...values, scope: 'store' })).toMatchObject(
      { storeId: 'store-1' },
    );
  });

  it('preselects the organization and store of a one-store group', () => {
    expect(
      toEvalGroupFormValues({
        ...group('mine', 'store-1'),
        organizationId: 'org-1',
      }),
    ).toMatchObject({
      scope: 'store',
      organizationId: 'org-1',
      storeId: 'store-1',
    });
  });
});

describe('toEvalGradeRequest', () => {
  it('says nothing of the guest where the result does not', () => {
    const grading = { status: 'graded' as const, changed: false };

    expect(toEvalGradeRequest(grading)).toEqual({ problems: [] });
    expect(toEvalGradeRequest({ ...grading, guestValid: false })).toEqual({
      guestValid: false,
      problems: [],
    });
  });
});
