/**
 * Names of the simulated guest's and the graders' versions, so that runs and
 * gradings made before and after a change to either can be told apart.
 *
 * `aiOrderingEval.versions.test.ts` pins a hash of each side's prompt texts,
 * so editing a text without bumping its version fails the suite. A change in
 * code logic alone is not caught there: bump the version by hand.
 */

/** Stored on each run. */
export const AI_ORDERING_EVAL_GUEST_VERSION = 'guest-v1';

/**
 * Stored on each grading result. The guest grader and the assistant grader
 * share it.
 */
export const AI_ORDERING_EVAL_GRADER_VERSION = 'grader-v1';
