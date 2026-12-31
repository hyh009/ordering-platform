/**
 * The grader versions of a run's results, as one value. `—` when nothing is
 * graded; `notRecorded` stands for results stored without a version.
 */
export function formatEvalGraderVersions(
  versions: (string | null)[],
  notRecorded: string,
): string {
  return versions.map((version) => version ?? notRecorded).join(', ') || '—';
}
