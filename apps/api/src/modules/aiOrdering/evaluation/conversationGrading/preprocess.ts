/**
 * Cleans the grading model's raw text before it is parsed as JSON. A fix for a
 * newly seen problem is one more step in the list, and must leave valid JSON
 * meaning the same.
 */

const STEPS: ReadonlyArray<(text: string) => string> = [
  // Seen: some models wrap the JSON in a code fence.
  (text) => text.replace(/^```(?:json)?\s*/, '').replace(/\s*```$/, ''),
  // Seen: gpt-oss in strict mode writes one extra `{` first, with no extra `}`.
  // Valid JSON never starts with two, so only a broken answer matches.
  (text) => text.replace(/^\{\s*(?=\{)/, ''),
];

export function preprocessGradingAnswer(text: string): string {
  return STEPS.reduce((current, step) => step(current), text.trim());
}
