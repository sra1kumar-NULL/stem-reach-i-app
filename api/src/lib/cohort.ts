/**
 * The cohort gate for a daily set: no cohort rows = every student; otherwise
 * the student's class_section must match one exactly (case-sensitive). Shared
 * by the feed, submissions and practice so they can never disagree.
 */
export function inCohort(cohorts: readonly string[], classSection: string | null | undefined): boolean {
  if (cohorts.length === 0) return true;
  return classSection != null && cohorts.includes(classSection);
}
