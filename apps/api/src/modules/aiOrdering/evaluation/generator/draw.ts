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

export function weightedOne<T extends { weight: number }>(
  random: Random,
  values: readonly T[],
): T {
  let remaining = random() * values.reduce((sum, v) => sum + v.weight, 0);

  for (const value of values) {
    remaining -= value.weight;

    if (remaining < 0) {
      return value;
    }
  }

  return values[values.length - 1] as T;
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
 * Balanced picking that follows weights as long-run shares. Every round each
 * candidate earns its share of the picks and a picked one pays one, so whoever
 * is furthest behind goes next. A candidate that is not eligible earns nothing.
 */
export function createBalancer() {
  const credits = new Map<string, number>();

  return <T extends { id: string; weight: number }>(
    random: Random,
    candidates: readonly T[],
    count: number,
    accepts: (candidate: T, picked: T[]) => boolean = () => true,
  ): T[] => {
    const total = candidates.reduce((sum, c) => sum + c.weight, 0);

    for (const candidate of candidates) {
      credits.set(
        candidate.id,
        (credits.get(candidate.id) ?? 0) + (count * candidate.weight) / total,
      );
    }

    // Rounded, so that float drift does not decide what the seed should.
    const credit = (c: T) => Math.round((credits.get(c.id) ?? 0) * 1e6);
    const picked: T[] = [];

    for (const candidate of shuffle(random, candidates).sort(
      (a, b) => credit(b) - credit(a),
    )) {
      if (picked.length < count && accepts(candidate, picked)) {
        picked.push(candidate);
      }
    }

    for (const candidate of picked) {
      credits.set(candidate.id, (credits.get(candidate.id) ?? 0) - 1);
    }

    return picked;
  };
}
