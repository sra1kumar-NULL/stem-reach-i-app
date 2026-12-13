/**
 * School-calendar SQL fragments. The school day is a local-calendar concept
 * (see core/src/dates.ts), so every timestamptz column is bucketed by the
 * school timezone here, with the zone bound as a parameter (never string-built).
 */
import { sql, type SQL } from "drizzle-orm";
import { submissions, type dailySets, type questions } from "@stemreach/core/db/schema";

/** `YYYY-MM-DD` of a timestamptz column in the school timezone (parameterised, never string-built). */
export function localDayOf(column: SQL | typeof questions.createdAt, tz: string): SQL<string> {
  return sql<string>`to_char(${column} at time zone ${tz}, 'YYYY-MM-DD')`;
}

/** The instant a local calendar day starts in the school timezone. */
export function localDayStart(date: string, tz: string): SQL {
  return sql`(${date}::timestamp at time zone ${tz})`;
}

/** The school-calendar day (a Postgres `date`) a submission was answered on. */
export function answeredDaySql(tz: string): SQL {
  return sql`(${submissions.answeredAt} at time zone ${tz})::date`;
}

/**
 * THE definition of a late answer (ADR-0004): answered on a school day after
 * the set's date. `setDate` is a literal `YYYY-MM-DD` (bound) or the joined
 * `daily_sets.set_date` column. Used by the day view, the submission
 * response, participation and the teacher calendar.
 */
export function isLateSql(tz: string, setDate: string | typeof dailySets.setDate): SQL<boolean> {
  const day = typeof setDate === "string" ? sql`${setDate}::date` : sql`${setDate}`;
  return sql<boolean>`(${answeredDaySql(tz)} > ${day})`;
}
