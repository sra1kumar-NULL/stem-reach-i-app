/**
 * Practice on past days (feedback round D, ADR-0003): the days a student could
 * see, each day's answered and missed questions, and graded practice attempts.
 *
 * Practice NEVER touches submissions, streaks, review_states or reports: the
 * only write is one `practice_attempts` row per attempt. The student is always
 * the verified user; no id is read from the request.
 */
import { Hono } from "hono";
import { and, asc, desc, eq, gte, inArray, lt, sql } from "drizzle-orm";
import { dailySetSections, dailySets, practiceAttempts, questions, submissions, type Profile } from "@stemreach/core/db/schema";
import {
  PracticeAttemptRequest,
  PracticeDaysQuery,
  todayInTz,
  type PracticeAttemptResponse,
  type PracticeDayResponse,
  type PracticeDaysResponse,
  type PracticeStatus,
} from "@stemreach/core";
import { requireRole } from "../lib/auth.js";
import { cohortVisibleSql } from "../lib/cohort.js";
import { gradeAnswer } from "../lib/grading.js";
import { badRequest, HttpError, notFound, tooManyAttempts, type AppContext } from "../lib/http.js";
import { pickMissed, practiceEligibility, practiceSections, setSectionKey, summarizeDays } from "../lib/practice.js";
import { sectionTarget, targetsBySection } from "../lib/progress.js";
import { FailureLimiter } from "../lib/rate-limit.js";
import { servableWhere } from "../lib/reviews.js";
import { toStudentQuestionDto } from "../lib/student-question-dto.js";
import { parseBody, parseOr400, uuidParam } from "../lib/validate.js";

/** Each attempt returns the answer key and writes a row, so attempts are capped per student. */
export const ATTEMPTS_PER_HOUR = 300;
const ATTEMPT_WINDOW_MS = 3_600_000;

type QuestionRow = typeof questions.$inferSelect;
type DaySet = { id: string; setDate: string };
type DayItem = { row: QuestionRow; status: PracticeStatus };

/** First calendar day (school timezone) the student's account existed; null when unknown (no lower bound). */
function joinedOn(profile: Profile, tz: string): string | null {
  return profile.createdAt ? todayInTz(tz, new Date(profile.createdAt)) : null;
}

/** Sections of TODAY's set as this student sees it (see practiceSections). */
async function todaysSections(ctx: AppContext, profile: Profile, today: string): Promise<Set<string>> {
  const rows = await ctx.db
    .select({ id: dailySetSections.sectionId })
    .from(dailySetSections)
    .innerJoin(dailySets, eq(dailySets.id, dailySetSections.dailySetId))
    .where(and(eq(dailySets.setDate, today), cohortVisibleSql(ctx.db, profile.classSection)));
  return new Set(rows.map((r) => r.id));
}

/**
 * Loads a set this student's class can see (another class's set is a missing
 * row, so the same 404) and decides whether it may be practised.
 * Reads: the set.
 */
async function loadDay(ctx: AppContext, profile: Profile, setId: string, today: string) {
  const [set] = await ctx.db
    .select({ id: dailySets.id, setDate: dailySets.setDate })
    .from(dailySets)
    .where(and(eq(dailySets.id, setId), cohortVisibleSql(ctx.db, profile.classSection)))
    .limit(1);
  if (!set) throw notFound("day not found");
  return { set, eligibility: practiceEligibility({ setDate: set.setDate, today, joinedOn: joinedOn(profile, ctx.timezone) }) };
}

/**
 * THE list of questions a day offers for practice; the day view shows it and
 * attempts are accepted only for questions in it. Answered ones first, then
 * the missed ones rebuilt from current servability. Only servable questions
 * are listed, but every answer of that day counts toward its topic, so a
 * question archived or switched off later never turns a done day into missed.
 * Reads: set sections, today's sections, answered, servable questions of the
 * practised topics (targets and the missed pool both come from that read).
 */
async function dayQuestions(ctx: AppContext, profile: Profile, studentId: string, set: DaySet, today: string): Promise<DayItem[]> {
  const pref = profile.questionLanguage;
  const setSections = await ctx.db.select({ id: dailySetSections.sectionId }).from(dailySetSections).where(eq(dailySetSections.dailySetId, set.id));
  const onFeedToday = await todaysSections(ctx, profile, today);
  const sectionIds = practiceSections(
    setSections.map((s) => s.id),
    onFeedToday,
  );

  const answered = await ctx.db
    .select({ question: questions, isCorrect: submissions.isCorrect, servable: sql<boolean>`(${servableWhere(pref)})` })
    .from(submissions)
    .innerJoin(questions, eq(questions.id, submissions.questionId))
    .where(and(eq(submissions.studentId, studentId), eq(submissions.dailySetId, set.id)))
    .orderBy(asc(submissions.answeredAt), asc(questions.id));

  const answeredIds = new Set<string>();
  const answeredBySection = new Map<string, number>();
  for (const a of answered) {
    answeredIds.add(a.question.id);
    answeredBySection.set(a.question.sectionId, (answeredBySection.get(a.question.sectionId) ?? 0) + 1);
  }

  let missed: QuestionRow[] = [];
  if (sectionIds.length > 0) {
    const servable = await ctx.db
      .select()
      .from(questions)
      .where(and(inArray(questions.sectionId, sectionIds), servableWhere(pref)))
      .orderBy(asc(questions.id));
    const servableCount = new Map<string, number>();
    for (const q of servable) servableCount.set(q.sectionId, (servableCount.get(q.sectionId) ?? 0) + 1);
    const targets = new Map([...servableCount].map(([id, n]) => [id, sectionTarget(n)]));
    missed = pickMissed(
      targets,
      answeredBySection,
      servable.filter((q) => !answeredIds.has(q.id)),
    );
  }

  // Answered rows can include due reviews from other topics; the same today rule applies to them.
  return [
    ...answered
      .filter((a) => a.servable !== false && !onFeedToday.has(a.question.sectionId))
      .map((a): DayItem => ({ row: a.question, status: a.isCorrect === true ? "correct" : "wrong" })),
    ...missed.map((row): DayItem => ({ row, status: "missed" })),
  ];
}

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
