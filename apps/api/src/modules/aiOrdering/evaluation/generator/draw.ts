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

/**
 * Balanced picking that follows weights as long-run shares. Every pick each
 * candidate earns its share and the picked one pays one, so whoever is furthest
 * behind goes next.
 */
export function createBalancer() {
  const credits = new Map<string, number>();

  return <T extends { id: string; weight: number }>(
    random: Random,
    candidates: readonly T[],
  ): T => {
    const total = candidates.reduce((sum, c) => sum + c.weight, 0);

    for (const candidate of candidates) {
      credits.set(
        candidate.id,
        (credits.get(candidate.id) ?? 0) + candidate.weight / total,
      );
    }

    // Rounded, so that float drift does not decide what the seed should.
    const credit = (c: T) => Math.round((credits.get(c.id) ?? 0) * 1e6);
    const picked = shuffle(random, candidates).sort(
      (a, b) => credit(b) - credit(a),
    )[0]!;

    credits.set(picked.id, credits.get(picked.id)! - 1);

    return picked;
  };
}
