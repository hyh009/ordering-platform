/**
 * Reading the simulated guest's reply: one JSON object, validated.
 *
 * Lenient about the wrapping (code fences, a stray sentence around the object,
 * `null` for an absent field), strict about the content: a reply that does not
 * say what the guest typed and where it stands is not usable.
 */

import { z } from 'zod';

import type { SimulatorOutput } from '@src/modules/aiOrdering/evaluation/simulator/types';

const optional = <T extends z.ZodType>(schema: T) =>
  z.preprocess(
    (value) => (value === null || value === '' ? undefined : value),
    schema.optional(),
  );

const requestedSchema = z.object({
  action: z.enum(['add', 'update', 'remove', 'ask', 'other']),
  product: optional(z.string().trim().min(1)),
  quantity: optional(z.number().int().min(1)),
  options: optional(z.array(z.string().trim().min(1))),
});

const simulatorOutputSchema = z.object({
  message: z.string().trim(),
  requested: z.preprocess((value) => value ?? [], z.array(requestedSchema)),
  currentStep: z.number().int().min(1),
  proposalDecision: optional(z.enum(['accept', 'reject', 'ignore'])),
  selectedOption: optional(z.string().trim().min(1)),
  status: z.enum(['continue', 'done', 'give_up']),
  reason: z.string().trim().min(1),
});

export type SimulatorOutputParse =
  | { ok: true; output: SimulatorOutput }
  | { ok: false; error: string };

export function parseSimulatorOutput(raw: string): SimulatorOutputParse {
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');

  if (start === -1 || end <= start) {
    return { ok: false, error: 'no JSON object found' };
  }

  let value: unknown;

  try {
    value = JSON.parse(raw.slice(start, end + 1));
  } catch (error) {
    return {
      ok: false,
      error: `invalid JSON: ${error instanceof Error ? error.message : String(error)}`,
    };
  }

  const parsed = simulatorOutputSchema.safeParse(value);

  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues
        .map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`)
        .join('; '),
    };
  }

  const output: SimulatorOutput = parsed.data;

  return { ok: true, output };
}
