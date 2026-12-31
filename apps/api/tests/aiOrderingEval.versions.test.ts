import { createHash } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import {
  graderPromptSamples,
  guestPromptSamples,
} from './fixtures/aiOrderingEvalPrompts.js';
import {
  AI_ORDERING_EVAL_GRADER_VERSION,
  AI_ORDERING_EVAL_GUEST_VERSION,
} from '../src/modules/aiOrdering/evaluation/versions.js';

/**
 * The hash of each version's prompt texts. A failure here means a text the
 * guest or a grader is sent has changed: bump the version in `versions.ts` and
 * add its hash, never overwrite a released one.
 */
const PINNED_GUEST: Record<string, string> = {
  'guest-v1': 'a5c48a2ace37',
};
const PINNED_GRADER: Record<string, string> = {
  'grader-v1': '148f2b2d7d98',
};

const hashOf = (texts: string[]) =>
  createHash('sha256').update(JSON.stringify(texts)).digest('hex').slice(0, 12);

describe('AI ordering eval versions', () => {
  it('pins the guest prompt texts to the guest version', () => {
    expect(
      hashOf(guestPromptSamples()),
      `guest prompt texts changed: bump ${AI_ORDERING_EVAL_GUEST_VERSION}`,
    ).toBe(PINNED_GUEST[AI_ORDERING_EVAL_GUEST_VERSION]);
  });

  it('pins the grading prompt texts to the grader version', () => {
    expect(
      hashOf(graderPromptSamples()),
      `grading prompt texts changed: bump ${AI_ORDERING_EVAL_GRADER_VERSION}`,
    ).toBe(PINNED_GRADER[AI_ORDERING_EVAL_GRADER_VERSION]);
  });
});
