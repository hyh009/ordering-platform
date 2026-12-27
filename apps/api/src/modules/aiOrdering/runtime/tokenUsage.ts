/** The tokens one model call used, as its provider reported them. */
export type AiOrderingTokenUsage = {
  /** Cached input tokens included. */
  inputTokens: number;
  outputTokens: number;
};

type UsageMetadata = {
  input_tokens?: unknown;
  output_tokens?: unknown;
  total_tokens?: unknown;
};

const isCount = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);

/**
 * A LangChain message's `usage_metadata`. `undefined` means the call reported
 * no usage, which is not the same as using nothing.
 */
export function readAiOrderingTokenUsage(
  message: unknown,
): AiOrderingTokenUsage | undefined {
  const usage = (message as { usage_metadata?: UsageMetadata } | undefined)
    ?.usage_metadata;
  const input = usage?.input_tokens;
  const output = usage?.output_tokens;

  if (!isCount(input) || !isCount(output)) {
    return undefined;
  }

  const total = usage?.total_tokens;
  // Gemini's `output_tokens` leaves out the thinking tokens, which are billed
  // as output; only its `total_tokens` includes them. On the other routes the
  // total is input plus output, so this changes nothing there.
  const outputTokens = isCount(total)
    ? Math.max(output, total - input)
    : output;

  // The Gemini converter turns absent counts into zeros.
  if (input === 0 && outputTokens === 0) {
    return undefined;
  }

  return { inputTokens: input, outputTokens };
}
