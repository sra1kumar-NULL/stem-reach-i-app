/**
 * Practice on past days (ADR-0003) and pending questions (ADR-0004): the days
 * a student could see with their answered / pending / missed counts, each
 * day's questions, and graded practice attempts.
 *
 * Practice NEVER touches submissions, streaks, review_states or reports: the
 * only write is one `practice_attempts` row per attempt. Pending questions are
 * answered through POST /api/submissions, never here. The student is always
 * the verified user; no id is read from the request.
 */
import { Hono, type MiddlewareHandler } from "hono";
import { and, desc, eq, gte, inArray, lt, sql } from "drizzle-orm";
import { dailySets, practiceAttempts } from "@stemreach/core/db/schema";
import {
  PracticeAttemptRequest,
  PracticeDaysQuery,
  todayInTz,
  type PracticeAttemptResponse,
  type PracticeDayDto,
  type PracticeDayResponse,
  type PracticeDaysResponse,
} from "@stemreach/core";
import { requireRole } from "../lib/auth.js";
import { cohortVisibleSql } from "../lib/cohort.js";
import { gradeAnswer } from "../lib/grading.js";
import { badRequest, HttpError, notFound, tooManyAttempts, type AppContext } from "../lib/http.js";
import { dayQuestions, joinedOn, loadDay, loadWindow, pendingDayOf } from "../lib/past-days.js";
import { pendingUntil } from "../lib/practice.js";
import { FailureLimiter } from "../lib/rate-limit.js";
import { sectionLabels } from "../lib/section-labels.js";
import { toStudentQuestionDto } from "../lib/student-question-dto.js";
import { parseBody, parseOr400, uuidParam } from "../lib/validate.js";

/** Each attempt returns the answer key and writes a row, so attempts are capped per student. */
export const ATTEMPTS_PER_HOUR = 300;
const ATTEMPT_WINDOW_MS = 3_600_000;
/** Day list and day view reads per student per hour: each loads the student's whole window. */
export const READS_PER_HOUR = 600;

export function routes(
  ctx: AppContext,
  // Injectable for tests. Per-instance memory: not shared across replicas.
  limiter = new FailureLimiter({ max: ATTEMPTS_PER_HOUR, windowMs: ATTEMPT_WINDOW_MS }),
  readLimiter = new FailureLimiter({ max: READS_PER_HOUR, windowMs: ATTEMPT_WINDOW_MS }),
): Hono {
  const app = new Hono();
  app.use("*", requireRole("student"));
  // Every day list / day view read counts toward the student's hourly read cap, checked before any query.
  const capReads: MiddlewareHandler = async (c, next) => {
    const studentId = c.var.user.id;
    const retryAfter = readLimiter.retryAfterSeconds(studentId);
    if (retryAfter > 0) return tooManyAttempts(c, "Too many requests. Take a break and try again later.", retryAfter);
    readLimiter.recordFailure(studentId);
    await next();
  };
  app.use("/days/*", capReads); // Hono's "/days/*" also matches "/days" itself

  // GET /api/practice/days?before=&limit= — past days of the student's class, newest first.
  // Reads: sets (limit + 1), loadWindow (the window plus this page, see lib/past-days.ts), practiced.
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

    // The whole window is loaded even when the page holds part of it: a day's
    // pending questions depend on every older day in the window.
    const window = await loadWindow(ctx, profile, studentId, today, sets);
    const setIds = sets.map((s) => s.id);
    const practicedRows = await ctx.db
      .select({ dailySetId: practiceAttempts.dailySetId, n: sql<number>`count(distinct ${practiceAttempts.questionId})::int` })
      .from(practiceAttempts)
      .where(and(eq(practiceAttempts.studentId, studentId), inArray(practiceAttempts.dailySetId, setIds)))
      .groupBy(practiceAttempts.dailySetId);
    const practiced = new Map(practicedRows.map((r) => [r.dailySetId, Number(r.n)]));

    const days: PracticeDayDto[] = sets.map((s) => {
      const d = window.byId.get(s.id);
      return {
        daily_set_id: s.id,
        date: s.date,
        answered: d?.answered ?? 0,
        total: d?.total ?? 0,
        missed: d?.missed ?? 0,
        pending: d?.pending ?? 0,
        practiced: practiced.get(s.id) ?? 0,
      };
    });
    return c.json({ days, next_before } satisfies PracticeDaysResponse);
  });

  // GET /api/practice/days/:id — the day's answered (with review), pending and missed questions.
  // No answer key on pending or missed questions. Reads: the set, dayQuestions, section labels.
  app.get("/days/:id", async (c) => {
    const setId = uuidParam(c);
    const { id: studentId, profile } = c.var.user;
    const today = todayInTz(ctx.timezone);
    const { set, eligibility } = await loadDay(ctx, profile, setId, today);
    if (eligibility !== "ok") throw notFound("day not found");

    const { items, day } = await dayQuestions(ctx, profile, studentId, set, today);
    const body: PracticeDayResponse = {
      daily_set_id: set.id,
      date: set.setDate,
      questions: items.map(({ row, status, review }) => ({ ...toStudentQuestionDto(row), status, ...(review ? { review } : {}) })),
      pending_until: day?.inWindow ? pendingUntil(set.setDate) : null,
      sections: await sectionLabels(ctx.db, [...new Set(items.map((i) => i.row.sectionId))]),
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

    const { items, window } = await dayQuestions(ctx, profile, studentId, set, today);
    // A pending question still counts: practising it would hand out its answer key (ADR-0004).
    const pendingOn = pendingDayOf(window, body.question_id);
    if (pendingOn) {
      throw new HttpError(409, "answer_pending_first", `This question still counts for ${pendingOn.date}: answer it there first`);
    }
    const item = items.find((i) => i.row.id === body.question_id);
    if (!item) throw badRequest("question is not part of this day");
    const question = item.row;

    const { isCorrect, selectedOption, selfEval } = gradeAnswer(question, body);
    await ctx.db.insert(practiceAttempts).values({ studentId, questionId: question.id, dailySetId: set.id, selectedOption, selfEval, isCorrect });

    const res: PracticeAttemptResponse = { is_correct: isCorrect, correct_option: question.correctOption, explanation: question.explanation };
    return c.json(res);
  });

  return app;
}
