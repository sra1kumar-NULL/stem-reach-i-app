import { Hono } from "hono";
import { and, asc, count, countDistinct, eq, getTableColumns, gte, inArray, lt, lte, sql } from "drizzle-orm";
import { chapters, dailySetSections, dailySets, profiles, questions, sections, submissions } from "@stemreach/core/db/schema";
import {
  CalendarDayQuery,
  CalendarQuery,
  DayQuestionsQuery,
  addDaysIso,
  isValidIsoDate,
  type CalendarDayDto,
  type CalendarDayResponse,
  type CalendarMonthResponse,
  type DayQuestionsResponse,
} from "@stemreach/core";
import { requireRole } from "../lib/auth.js";
import { isLateSql, localDayOf, localDayStart } from "../lib/dates.js";
import { badRequest, type AppContext } from "../lib/http.js";
import { servableCounts, targetsFromCounts } from "../lib/progress.js";
import { toTeacherQuestionDto } from "../lib/question-dto.js";
import { servableBaseWhere } from "../lib/reviews.js";
import { parseOr400 } from "../lib/validate.js";
import { activationRange } from "./activations.js";

type QuestionRow = typeof questions.$inferSelect;

/** First day, and the first day AFTER the month, as ISO dates. `2028-02` -> 2028-02-01 / 2028-03-01. */
export function monthBounds(month: string): { first: string; nextFirst: string } {
  const first = `${month}-01`;
  const [y, m] = month.split("-").map(Number);
  const nextFirst = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`;
  return { first, nextFirst };
}

function share(answered: number, total: number): number {
  if (total <= 0) return 0;
  return Math.min(1, answered / total);
}

/** Upper bound for questions listed on one calendar day. */
const DAY_QUESTION_LIMIT = 500;
/** Upper bound for questions listed per topic on a day's question list. */
export const DAY_LIST_LIMIT = 200;

export function routes(ctx: AppContext): Hono {
  const app = new Hono();

  // GET /api/calendar?month=YYYY-MM — only days with data
  app.get("/", requireRole("teacher"), async (c) => {
    const { month } = parseOr400(CalendarQuery, c.req.query());
    const { first, nextFirst } = monthBounds(month);
    const tz = ctx.timezone;

    const createdDay = localDayOf(questions.createdAt, tz);
    const created = await ctx.db
      .select({ day: createdDay, n: count() })
      .from(questions)
      .where(and(gte(questions.createdAt, localDayStart(first, tz)), lt(questions.createdAt, localDayStart(nextFirst, tz))))
      .groupBy(sql`1`);

    const inMonth = and(gte(dailySets.setDate, first), lt(dailySets.setDate, nextFirst));
    const activated = await ctx.db
      .select({ day: dailySets.setDate, n: count(dailySetSections.sectionId) })
      .from(dailySets)
      .leftJoin(dailySetSections, eq(dailySetSections.dailySetId, dailySets.id))
      .where(inMonth)
      .groupBy(dailySets.setDate);

    const answered = await ctx.db
      .select({ day: dailySets.setDate, n: countDistinct(submissions.studentId) })
      .from(dailySets)
      .innerJoin(submissions, eq(submissions.dailySetId, dailySets.id))
      .where(inMonth)
      .groupBy(dailySets.setDate);

    const [students] = await ctx.db.select({ n: count() }).from(profiles).where(eq(profiles.role, "student"));
    const totalStudents = Number(students?.n ?? 0);

    const days = new Map<string, CalendarDayDto>();
    const dayFor = (date: string): CalendarDayDto => {
      let d = days.get(date);
      if (!d) {
        d = { date, created_count: 0, activated_section_count: 0, participation_pct: null };
        days.set(date, d);
      }
      return d;
    };
    for (const r of created) dayFor(r.day).created_count = Number(r.n);
    for (const r of activated) dayFor(r.day).activated_section_count = Number(r.n);
    const answeredBy = new Map(answered.map((r) => [r.day, Number(r.n)]));
    for (const d of days.values()) {
      d.participation_pct = d.activated_section_count > 0 ? share(answeredBy.get(d.date) ?? 0, totalStudents) : null;
    }

    const body: CalendarMonthResponse = {
      month,
      days: [...days.values()].filter((d) => d.created_count > 0 || d.activated_section_count > 0).sort((a, b) => a.date.localeCompare(b.date)),
    };
    return c.json(body);
  });

  // GET /api/calendar/day?date=YYYY-MM-DD
  app.get("/day", requireRole("teacher"), async (c) => {
    const { date } = parseOr400(CalendarDayQuery, c.req.query());
    if (!isValidIsoDate(date)) throw badRequest("date must be a real calendar date (YYYY-MM-DD)");
    const tz = ctx.timezone;

    const { activations } = await activationRange(ctx, date, date);
    const set = activations[0];

    const created = await ctx.db
      .select()
      .from(questions)
      .where(and(gte(questions.createdAt, localDayStart(date, tz)), lt(questions.createdAt, localDayStart(addDaysIso(date, 1), tz))))
      .orderBy(asc(questions.createdAt), asc(questions.id))
      .limit(DAY_QUESTION_LIMIT);

    let participation: CalendarDayResponse["participation"] = null;
    let lateAnswers = 0;
    if (set) {
      // Late answers (ADR-0004) count toward the day's participation and are counted separately.
      const [answered] = await ctx.db
        .select({ n: countDistinct(submissions.studentId), late: sql<number>`count(*) filter (where ${isLateSql(tz, set.date)})::int` })
        .from(submissions)
        .where(eq(submissions.dailySetId, set.daily_set_id));
      const [students] = await ctx.db.select({ n: count() }).from(profiles).where(eq(profiles.role, "student"));
      participation = { answered_students: Number(answered?.n ?? 0), total_students: Number(students?.n ?? 0) };
      lateAnswers = Number(answered?.late ?? 0);
    }

    const body: CalendarDayResponse = {
      date,
      activated_sections: set?.sections ?? [],
      questions_created: created.map((q) => toTeacherQuestionDto(q)),
      participation,
      late_answers: lateAnswers,
    };
    return c.json(body);
  });

  // GET /api/calendar/day/questions?date=YYYY-MM-DD — read-only: per activated topic, the
  // questions students can be served from it now (every language, capped) and how many each
  // language preference is served per student.
  // Reads: the day's topics; then, when there are any, one grouped servable count per
  // (topic, language) and one list capped at DAY_LIST_LIMIT + 1 per topic (row_number).
  // Three queries however many topics the day has.
  app.get("/day/questions", requireRole("teacher"), async (c) => {
    const { date } = parseOr400(DayQuestionsQuery, c.req.query());

    const topics = await ctx.db
      .select({ id: sections.id, section_no: sections.sectionNo, name: sections.name, chapter: chapters.name, subject: chapters.subject })
      .from(dailySetSections)
      .innerJoin(dailySets, eq(dailySets.id, dailySetSections.dailySetId))
      .innerJoin(sections, eq(sections.id, dailySetSections.sectionId))
      .innerJoin(chapters, eq(chapters.id, sections.chapterId))
      .where(eq(dailySets.setDate, date))
      .orderBy(asc(chapters.ncertNo), asc(sections.sortOrder));

    if (topics.length === 0) return c.json({ date, sections: [] } satisfies DayQuestionsResponse);
    const ids = topics.map((t) => t.id);

    const counts = await servableCounts(ctx.db, ids);
    const ranked = ctx.db
      .select({
        ...getTableColumns(questions),
        rn: sql<number>`row_number() over (partition by ${questions.sectionId} order by ${questions.createdAt}, ${questions.id})`.as("rn"),
      })
      .from(questions)
      .where(and(inArray(questions.sectionId, ids), servableBaseWhere()))
      .as("ranked");
    const listed = await ctx.db
      .select()
      .from(ranked)
      .where(lte(ranked.rn, DAY_LIST_LIMIT + 1))
      .orderBy(asc(ranked.sectionId), asc(ranked.rn));

    const bySection = new Map<string, QuestionRow[]>();
    for (const { rn: _rn, ...q } of listed) {
      const list = bySection.get(q.sectionId) ?? [];
      list.push(q);
      bySection.set(q.sectionId, list);
    }
    const out: DayQuestionsResponse["sections"] = topics.map((topic) => {
      const rows = bySection.get(topic.id) ?? [];
      return {
        ...topic,
        served_per_student: targetsFromCounts(counts.filter((r) => r.sectionId === topic.id)),
        truncated: rows.length > DAY_LIST_LIMIT,
        questions: rows.slice(0, DAY_LIST_LIMIT).map((q) => toTeacherQuestionDto(q)),
      };
    });

    const body: DayQuestionsResponse = { date, sections: out };
    return c.json(body);
  });

  return app;
}
