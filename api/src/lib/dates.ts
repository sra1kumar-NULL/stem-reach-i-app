/**
 * School-calendar SQL fragments. The school day is a local-calendar concept
 * (see core/src/dates.ts), so every timestamptz column is bucketed by the
 * school timezone here, with the zone bound as a parameter (never string-built).
 */
import { sql, type SQL } from "drizzle-orm";
import type { questions } from "@stemreach/core/db/schema";

/** `YYYY-MM-DD` of a timestamptz column in the school timezone (parameterised, never string-built). */
export function localDayOf(column: SQL | typeof questions.createdAt, tz: string): SQL<string> {
  return sql<string>`to_char(${column} at time zone ${tz}, 'YYYY-MM-DD')`;
}

/** The instant a local calendar day starts in the school timezone. */
export function localDayStart(date: string, tz: string): SQL {
  return sql`(${date}::timestamp at time zone ${tz})`;
}
