/**
 * Practice on past days (feedback round D, ADR-0003): the days a student could
 * see, each day's answered and missed questions, and graded practice attempts.
 *
 * Practice NEVER touches submissions, streaks, review_states or reports: the
 * only write is one `practice_attempts` row per attempt. The student is always
 * the verified user; no id is read from the request.
 */
import { Hono } from "hono";
import { and, desc, eq, gte, inArray, lt, sql } from "drizzle-orm";
import { dailySetSections, dailySets, practiceAttempts, questions, submissions } from "@stemreach/core/db/schema";
import {
  PracticeAttemptRequest,
  PracticeDaysQuery,
  todayInTz,
  type PracticeAttemptResponse,
  type PracticeDayResponse,
  type PracticeDaysResponse,
} from "@stemreach/core";
import { requireRole } from "../lib/auth.js";
import { cohortVisibleSql } from "../lib/cohort.js";
import { gradeAnswer } from "../lib/grading.js";
import { badRequest, HttpError, notFound, tooManyAttempts, type AppContext } from "../lib/http.js";
import { dayQuestions, joinedOn, loadDay, todaysSections } from "../lib/past-days.js";
import { practiceSections, setSectionKey, summarizeDays } from "../lib/practice.js";
import { targetsBySection } from "../lib/progress.js";
import { FailureLimiter } from "../lib/rate-limit.js";
import { toStudentQuestionDto } from "../lib/student-question-dto.js";
import { parseBody, parseOr400, uuidParam } from "../lib/validate.js";

/** Each attempt returns the answer key and writes a row, so attempts are capped per student. */
export const ATTEMPTS_PER_HOUR = 300;
const ATTEMPT_WINDOW_MS = 3_600_000;

export function routes(
  ctx: AppContext,
  // Injectable for tests. Per-instance memory: not shared across replicas.
  limiter = new FailureLimiter({ max: ATTEMPTS_PER_HOUR, windowMs: ATTEMPT_WINDOW_MS }),
): Hono {
  const app = new Hono();
  app.use("*", requireRole("student"));

  // GET /api/practice/days?before=&limit= — past days of the student's class, newest first.
  // Reads: sets (limit + 1), set sections, today's sections, targets, answered, practiced.
  app.get("/days", async (c) => {
    const { before, limit } = parseOr400(PracticeDaysQuery, c.req.query());
    const { id: studentId, profile } = c.var.user;
    const today = todayInTz(ctx.timezone);
    const upper = before && before < today ? before : today;
    const joined = joinedOn(profile, ctx.timezone);

    const rows = await ctx.db
      .select({ id: dailySets.id, date: dailySets.setDate })
      .from(dailySets)
      .where(and(lt(dailySets.setDate, upper), joined ? gte(dailySets.setDate, joined) : undefined, cohortVisibleSql(ctx.db, profile.classSection)))
      .orderBy(desc(dailySets.setDate))
      .limit(limit + 1);
    const sets = rows.slice(0, limit);
    const next_before = rows.length > limit ? (sets[sets.length - 1]?.date ?? null) : null;
    if (sets.length === 0) return c.json({ days: [], next_before: null } satisfies PracticeDaysResponse);

    const setIds = sets.map((s) => s.id);
    const links = await ctx.db
      .select({ dailySetId: dailySetSections.dailySetId, sectionId: dailySetSections.sectionId })
      .from(dailySetSections)
      .where(inArray(dailySetSections.dailySetId, setIds));
    const onFeedToday = await todaysSections(ctx, profile, today);
    const linksBySet = new Map<string, string[]>();
    for (const l of links) {
      const list = linksBySet.get(l.dailySetId) ?? [];
      list.push(l.sectionId);
      linksBySet.set(l.dailySetId, list);
    }
    const sectionsBySet = new Map([...linksBySet].map(([setId, ids]) => [setId, practiceSections(ids, onFeedToday)]));
    const targets = await targetsBySection(ctx.db, [...new Set(links.map((l) => l.sectionId))], profile.questionLanguage);

    const answeredRows = await ctx.db
      .select({ dailySetId: submissions.dailySetId, sectionId: questions.sectionId, n: sql<number>`count(distinct ${submissions.questionId})::int` })
      .from(submissions)
      .innerJoin(questions, eq(questions.id, submissions.questionId))
      .innerJoin(dailySetSections, and(eq(dailySetSections.dailySetId, submissions.dailySetId), eq(dailySetSections.sectionId, questions.sectionId)))
      // Every answer counts, servable or not, like the day view (see dayQuestions).
      .where(and(eq(submissions.studentId, studentId), inArray(submissions.dailySetId, setIds)))
      .groupBy(submissions.dailySetId, questions.sectionId);
    const practicedRows = await ctx.db
      .select({ dailySetId: practiceAttempts.dailySetId, n: sql<number>`count(distinct ${practiceAttempts.questionId})::int` })
      .from(practiceAttempts)
      .where(and(eq(practiceAttempts.studentId, studentId), inArray(practiceAttempts.dailySetId, setIds)))
      .groupBy(practiceAttempts.dailySetId);

    const days = summarizeDays(
      sets,
      sectionsBySet,
      targets,
      new Map(answeredRows.map((r) => [setSectionKey(r.dailySetId, r.sectionId), Number(r.n)])),
      new Map(practicedRows.map((r) => [r.dailySetId, Number(r.n)])),
    );
    return c.json({ days, next_before } satisfies PracticeDaysResponse);
  });

  // GET /api/practice/days/:id — the day's answered and missed questions (no answer key).
  app.get("/days/:id", async (c) => {
    const setId = uuidParam(c);
    const { id: studentId, profile } = c.var.user;
    const today = todayInTz(ctx.timezone);
    const { set, eligibility } = await loadDay(ctx, profile, setId, today);
    if (eligibility !== "ok") throw notFound("day not found");

    const items = await dayQuestions(ctx, profile, studentId, set, today);
    const body: PracticeDayResponse = {
      daily_set_id: set.id,
      date: set.setDate,
      questions: items.map(({ row, status }) => ({ ...toStudentQuestionDto(row), status })),
    };
    return c.json(body);
  });

  // POST /api/practice/attempts — grade one practice answer; one practice_attempts row, nothing else.
  app.post("/attempts", async (c) => {
    const body = await parseBody(c, PracticeAttemptRequest);
    const { id: studentId, profile } = c.var.user;

    const retryAfter = limiter.retryAfterSeconds(studentId);
    if (retryAfter > 0) return tooManyAttempts(c, "Too many practice answers. Take a break and try again later.", retryAfter);
    // FailureLimiter counts whatever the caller records; here every attempt counts toward the hourly cap.
    limiter.recordFailure(studentId);

    const today = todayInTz(ctx.timezone);
    const { set, eligibility } = await loadDay(ctx, profile, body.daily_set_id, today);
    if (eligibility === "today") throw new HttpError(409, "practice_today", "Today's questions are on your feed");
    if (eligibility !== "ok") throw notFound("day not found");

    const item = (await dayQuestions(ctx, profile, studentId, set, today)).find((i) => i.row.id === body.question_id);
    if (!item) throw badRequest("question is not part of this day");
    const question = item.row;

    const { isCorrect, selectedOption, selfEval } = gradeAnswer(question, body);
    await ctx.db.insert(practiceAttempts).values({ studentId, questionId: question.id, dailySetId: set.id, selectedOption, selfEval, isCorrect });

    const res: PracticeAttemptResponse = { is_correct: isCorrect, correct_option: question.correctOption, explanation: question.explanation };
    return c.json(res);
  });

  return app;
}
