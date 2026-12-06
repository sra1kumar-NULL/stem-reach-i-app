import { and, eq, exists, notExists, or, sql, type SQL } from "drizzle-orm";
import { dailySetCohorts, dailySets } from "@stemreach/core/db/schema";
import type { AppContext } from "./http.js";

/**
 * The cohort gate for a daily set: no cohort rows = every student; otherwise
 * the student's class_section must match one exactly (case-sensitive). Shared
 * by the feed, submissions and practice so they can never disagree.
 */
export function inCohort(cohorts: readonly string[], classSection: string | null | undefined): boolean {
  if (cohorts.length === 0) return true;
  return classSection != null && cohorts.includes(classSection);
}

/**
 * SQL twin of inCohort() for queries over `daily_sets`: the set has no cohort
 * rows, or one lists the student's class. Kept next to inCohort so the two
 * change together.
 */
export function cohortVisibleSql(db: AppContext["db"], classSection: string | null | undefined): SQL {
  const anyCohort = db.select({ one: sql`1` }).from(dailySetCohorts).where(eq(dailySetCohorts.dailySetId, dailySets.id));
  if (!classSection) return notExists(anyCohort);
  const mine = db
    .select({ one: sql`1` })
    .from(dailySetCohorts)
    .where(and(eq(dailySetCohorts.dailySetId, dailySets.id), eq(dailySetCohorts.classSection, classSection)));
  return or(notExists(anyCohort), exists(mine)) as SQL;
}
