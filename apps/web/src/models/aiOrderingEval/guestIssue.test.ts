import { describe, expect, it } from 'vitest';

import { toEvalGuestIssueTask } from './guestIssue';

describe('toEvalGuestIssueTask', () => {
  const issue = { type: 'missed' as const, reason: '原因' };

  it('names a one-off task by its rule, a built-in one translatably', () => {
    expect(
      toEvalGuestIssueTask({
        ...issue,
        step: 2,
        stepKind: 'landmine',
        ruleName: 'Change an option',
      }),
    ).toEqual({
      key: 'admin.aiOrderingEval.builtInRule.changeOption',
      fallback: 'Change an option',
    });
    expect(
      toEvalGuestIssueTask({
        ...issue,
        step: 2,
        stepKind: 'landmine',
        ruleName: '先問價格',
      }),
    ).toBe('先問價格');
  });

  it('names the kind of a step with no rule', () => {
    expect(
      toEvalGuestIssueTask({ ...issue, step: 1, stepKind: 'order' }),
    ).toMatchObject({ fallback: 'Order step' });
    expect(
      toEvalGuestIssueTask({ ...issue, step: 2, stepKind: 'landmine' }),
    ).toMatchObject({ fallback: 'One-off task' });
  });

  it('says an issue of no step is outside the goal', () => {
    expect(toEvalGuestIssueTask({ ...issue, step: null })).toMatchObject({
      fallback: 'Outside the goal',
    });
  });
});
