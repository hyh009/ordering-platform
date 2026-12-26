/** Seeded draws. Everything random in the generator goes through here. */

export type Random = () => number;

export function randomInt(random: Random, min: number, max: number): number {
  return min + Math.floor(random() * (max - min + 1));
}

export function pickOne<T>(random: Random, values: readonly T[]): T {
  return values[Math.floor(random() * values.length)] as T;
}

export function shuffle<T>(random: Random, values: readonly T[]): T[] {
  return values
    .map((value) => ({ value, key: random() }))
    .sort((a, b) => a.key - b.key)
    .map((entry) => entry.value);
}

/** Least used first, ties broken by the seed. */
export function leastUsed<T>(
  random: Random,
  values: readonly T[],
  usage: (value: T) => number,
): T[] {
  return shuffle(random, values).sort((a, b) => usage(a) - usage(b));
}

export function drawWeighted<T>(
  random: Random,
  choices: readonly { value: T; weight: number }[],
): T {
  let remaining =
    random() * choices.reduce((sum, choice) => sum + choice.weight, 0);

  for (const { value, weight } of choices) {
    remaining -= weight;

    if (remaining < 0) {
      return value;
    }
  }

  return choices.at(-1)!.value;
}

/** The middle of the range more often than its ends: 3..8 weighs 1,2,3,3,2,1. */
export function drawTowardMiddle(
  random: Random,
  min: number,
  max: number,
): number {
  return drawWeighted(
    random,
    Array.from({ length: max - min + 1 }, (_, index) => ({
      value: min + index,
      weight: Math.min(index, max - min - index) + 1,
    })),
  );
}
