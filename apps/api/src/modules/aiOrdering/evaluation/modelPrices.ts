/**
 * USD per 1M tokens, US region, looked up 2026-12-27.
 *
 * - Gemini: https://aistudio.google.com/docs/pricing. The output price includes
 *   thinking tokens.
 * - gpt-oss: the AWS public price list, AmazonBedrock us-east-1 (us-west-2 is
 *   the same), mantle standard tier.
 *
 * Cached input is charged at the normal input price on purpose, so the real
 * cost can be lower.
 */
export const AI_MODEL_PRICES = {
  'gemini/gemini-3.5-flash-lite': { input: 0.3, output: 2.5 },
  // Looked up 2026-12-29: the price from 2027-01-01. Until 2026-12-31 it is
  // 0.75 in, 3.75 out.
  'gemini/gemini-3.8-flash': { input: 1.5, output: 7.5 },
  'bedrock-mantle/openai.gpt-oss-120b': { input: 0.15, output: 0.6 },
  'bedrock-mantle/openai.gpt-oss-20b': { input: 0.07, output: 0.3 },
} as const satisfies Record<string, { input: number; output: number }>;
