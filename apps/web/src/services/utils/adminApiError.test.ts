import { describe, expect, it } from 'vitest';

import { ApiError } from '@/api/apiError';

import { getEvalGroupNamesInUse } from './adminApiError';

describe('getEvalGroupNamesInUse', () => {
  it('reads the group names a refused delete carries', () => {
    const error = new ApiError({
      statusCode: 409,
      message: 'in use',
      details: { groups: [{ id: '1', name: 'A' }, {}] },
    });

    expect(getEvalGroupNamesInUse(error)).toEqual(['A']);
    expect(getEvalGroupNamesInUse(new Error('other'))).toEqual([]);
  });
});
