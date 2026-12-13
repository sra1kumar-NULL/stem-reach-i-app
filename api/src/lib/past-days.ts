/**
 * DB-backed loaders for past days: practice (ADR-0003) and pending questions
 * (ADR-0004). The pure rules live in lib/practice.ts; these functions read
 * rows and hand them over, so the day list, the day view, practice attempts
 * and late answers in POST /api/submissions all share one loader
 * (`loadWindow`) and one classifier (`classifyWindow`).
 */
import { and, asc, eq, gte, inArray, lt, or, sql } from "drizzle-orm";
import { dailySetSections, dailySets, practiceAttempts, questions, submissions, type Profile } from "@stemreach/core/db/schema";
import { addDaysIso, PENDING_DAYS, todayInTz, type PracticeAnswerReview, type PracticeStatus } from "@stemreach/core";
import { cohortVisibleSql } from "./cohort.js";
import { isLateSql } from "./dates.js";
import { notFound, type AppContext } from "./http.js";
import { classifyWindow, dayMissed, practiceEligibility, practiceSections, type PoolQuestion, type WindowDay, type WindowInput } from "./practice.js";
import { servableWhere } from "./reviews.js";

type QuestionRow = typeof questions.$inferSelect;
export type DaySet = { id: string; setDate: string };
export type DayItem = { row: QuestionRow; status: PracticeStatus; review?: PracticeAnswerReview };

/** First calendar day (school timezone) the student's account existed; null when unknown (no lower bound). */
export function joinedOn(profile: Profile, tz: string): string | null {
  return profile.createdAt ? todayInTz(tz, new Date(profile.createdAt)) : null;
}

/** Sections of TODAY's set as this student sees it (see practiceSections). */
export async function todaysSections(ctx: AppContext, profile: Profile, today: string): Promise<Set<string>> {
  const rows = await ctx.db
    .select({ id: dailySetSections.sectionId })
    .from(dailySetSections)
    .innerJoin(dailySets, eq(dailySets.id, dailySetSections.dailySetId))
    .where(and(eq(dailySets.setDate, today), cohortVisibleSql(ctx.db, profile.classSection)));
  return new Set(rows.map((r) => r.id));
}

/**
 * Loads a set this student's class can see (another class's set is a missing
 * row, so the same 404) and decides whether it may be practised. `missing` is
 * the 404 message, so a caller can make every "not yours" case read the same
 * as an unknown set.
 * Reads: the set.
 */
export async function loadDay(ctx: AppContext, profile: Profile, setId: string, today: string, missing = "day not found") {
  const [set] = await ctx.db
    .select({ id: dailySets.id, setDate: dailySets.setDate })
    .from(dailySets)
    .where(and(eq(dailySets.id, setId), cohortVisibleSql(ctx.db, profile.classSection)))
    .limit(1);
  if (!set) throw notFound(missing);
  return { set, eligibility: practiceEligibility({ setDate: set.setDate, today, joinedOn: joinedOn(profile, ctx.timezone) }) };
}

export interface LoadedWindow<Q extends PoolQuestion = QuestionRow> {
  input: WindowInput<Q>;
  /** classifyWindow(input): the window days plus `extra`, oldest first. */
  days: WindowDay<Q>[];
  byId: Map<string, WindowDay<Q>>;
}

/**
 * Reads everything classifyWindow needs for this student: every past day in
 * the window their class can see (on or after they joined), plus `extra` days
 * the caller already loaded (a page of the day list, or the day being viewed),
 * which are classified too (outside the window: nothing pending).
 * Reads, in order: window sets, set sections, today's sections; then, only
 * when some topic counts: the servable pool (student's language, by id), the
 * student's answers in those topics that are in a loaded set (counts per set)
 * or on a pool question ("seen"), their practice attempts on pool questions
 * ("seen"). History reads are bounded by the window and the pool, never the
 * student's whole history.
 * The pool holds only `{ id, sectionId }` unless `content` is set (the day
 * view renders the questions; the day list and late answers only count).
 */
export async function loadWindow(
  ctx: AppContext,
  profile: Profile,
  studentId: string,
  today: string,
  extra?: readonly { id: string; date: string }[],
  opts?: { content?: false },
): Promise<LoadedWindow<PoolQuestion>>;
export async function loadWindow(
  ctx: AppContext,
  profile: Profile,
  studentId: string,
  today: string,
  extra: readonly { id: string; date: string }[],
  opts: { content: true },
): Promise<LoadedWindow<QuestionRow>>;
export async function loadWindow(
  ctx: AppContext,
  profile: Profile,
  studentId: string,
  today: string,
  extra: readonly { id: string; date: string }[] = [],
  opts: { content?: boolean } = {},
): Promise<LoadedWindow<PoolQuestion>> {
  const joined = joinedOn(profile, ctx.timezone);
  const from = addDaysIso(today, -PENDING_DAYS);
  const windowSets = await ctx.db
    .select({ id: dailySets.id, date: dailySets.setDate })
    .from(dailySets)
    .where(
      and(
        gte(dailySets.setDate, joined && joined > from ? joined : from),
        lt(dailySets.setDate, today),
        cohortVisibleSql(ctx.db, profile.classSection),
      ),
    );
  const sets = new Map<string, { id: string; date: string }>();
  for (const s of [...windowSets, ...extra]) sets.set(s.id, { id: s.id, date: s.date });

  const empty = (onFeedToday: ReadonlySet<string>): LoadedWindow<PoolQuestion> => {
    const input: WindowInput<PoolQuestion> = { today, days: [], onFeedToday, pool: [], seen: new Set(), answeredBySet: new Map() };
    return { input, days: [], byId: new Map() };
  };
  if (sets.size === 0) return empty(new Set());

  const setIds = [...sets.keys()];
  const links = await ctx.db
    .select({ dailySetId: dailySetSections.dailySetId, sectionId: dailySetSections.sectionId })
    .from(dailySetSections)
    .where(inArray(dailySetSections.dailySetId, setIds))
    // Stable topic order, so a day lists its pending questions in the same order on every fetch.
    .orderBy(asc(dailySetSections.sectionId));
  const onFeedToday = await todaysSections(ctx, profile, today);

  const sectionsBySet = new Map<string, string[]>();
  for (const l of links) {
    const list = sectionsBySet.get(l.dailySetId) ?? [];
    list.push(l.sectionId);
    sectionsBySet.set(l.dailySetId, list);
  }
  const days = [...sets.values()].map((s) => ({ id: s.id, date: s.date, sections: sectionsBySet.get(s.id) ?? [] }));
  const counted = [...new Set(days.flatMap((d) => practiceSections(d.sections, onFeedToday)))];

  let pool: PoolQuestion[] = [];
  const seen = new Set<string>();
  const answeredBySet = new Map<string, { id: string; sectionId: string }[]>();
  if (counted.length > 0) {
    const servablePool = and(inArray(questions.sectionId, counted), servableWhere(profile.questionLanguage));
    pool = opts.content
      ? await ctx.db.select().from(questions).where(servablePool).orderBy(asc(questions.id))
      : await ctx.db.select({ id: questions.id, sectionId: questions.sectionId }).from(questions).where(servablePool).orderBy(asc(questions.id));
    const poolIds = pool.map((q) => q.id);
    // Answers in a loaded set count toward that day, servable or not (an archived
    // question still counts toward its topic); answers in any other set matter
    // only when they make a pool question "seen".
    const answers = await ctx.db
      .select({ dailySetId: submissions.dailySetId, questionId: submissions.questionId, sectionId: questions.sectionId })
      .from(submissions)
      .innerJoin(questions, eq(questions.id, submissions.questionId))
      .where(
        and(
          eq(submissions.studentId, studentId),
          inArray(questions.sectionId, counted),
          or(inArray(submissions.dailySetId, setIds), inArray(submissions.questionId, poolIds)),
        ),
      );
    const attempts = await ctx.db
      .select({ questionId: practiceAttempts.questionId })
      .from(practiceAttempts)
      .where(and(eq(practiceAttempts.studentId, studentId), inArray(practiceAttempts.questionId, poolIds)))
      .groupBy(practiceAttempts.questionId);
    for (const a of answers) {
      seen.add(a.questionId);
      if (!sets.has(a.dailySetId)) continue;
      const list = answeredBySet.get(a.dailySetId) ?? [];
      list.push({ id: a.questionId, sectionId: a.sectionId });
      answeredBySet.set(a.dailySetId, list);
    }
    for (const a of attempts) seen.add(a.questionId);
  }

  const input: WindowInput<PoolQuestion> = { today, days, onFeedToday, pool, seen, answeredBySet };
  const classified = classifyWindow(input);
  return { input, days: classified, byId: new Map(classified.map((d) => [d.id, d])) };
}

/** The window day a question is pending on, if any (a question is pending on at most one day). */
export function pendingDayOf<Q extends PoolQuestion>(window: LoadedWindow<Q>, questionId: string): WindowDay<Q> | undefined {
  return window.days.find((d) => d.inWindow && d.pendingQuestions.some((q) => q.id === questionId));
}

/**
 * THE list of questions a day offers; the day view shows it and practice
 * attempts are accepted only for its answered and missed questions. Answered
 * ones first (with the stored answer for review), then pending (inside the
 * window), then missed, all from loadWindow + classifyWindow. Only servable
 * questions are listed, but every answer of that day counts toward its topic,
 * so a question archived or switched off later never turns a done day into
 * missed.
 * Reads: loadWindow (see there), then the day's answers.
 */
export async function dayQuestions(
  ctx: AppContext,
  profile: Profile,
  studentId: string,
  set: DaySet,
  today: string,
): Promise<{ items: DayItem[]; day: WindowDay<QuestionRow> | undefined; window: LoadedWindow }> {
  const window = await loadWindow(ctx, profile, studentId, today, [{ id: set.id, date: set.setDate }], { content: true });
  const day = window.byId.get(set.id);

  const answered = await ctx.db
    .select({
      question: questions,
      isCorrect: submissions.isCorrect,
      selectedOption: submissions.selectedOption,
      selfEval: submissions.selfEval,
      servable: sql<boolean>`(${servableWhere(profile.questionLanguage)})`,
      late: isLateSql(ctx.timezone, set.setDate),
    })
    .from(submissions)
    .innerJoin(questions, eq(questions.id, submissions.questionId))
    .where(and(eq(submissions.studentId, studentId), eq(submissions.dailySetId, set.id)))
    .orderBy(asc(submissions.answeredAt), asc(questions.id));

  const answeredIds = new Set(answered.map((a) => a.question.id));
  const pending = day?.pendingQuestions ?? [];
  const pendingAnywhere = new Set(window.days.flatMap((d) => d.pendingQuestions.map((q) => q.id)));
  const missed = day ? dayMissed(day, window.input.pool, answeredIds, pendingAnywhere) : [];
  const onFeedToday = window.input.onFeedToday;

  // Answered rows can include due reviews from other topics; the same today rule applies to them.
  return {
    day,
    window,
    items: [
      ...answered
        .filter((a) => a.servable !== false && !onFeedToday.has(a.question.sectionId))
        .map(
          (a): DayItem => ({
            row: a.question,
            status: a.isCorrect === true ? "correct" : "wrong",
            review: {
              selected_option: a.selectedOption ?? null,
              self_eval: a.selfEval ?? null,
              correct_option: a.question.correctOption ?? null,
              explanation: a.question.explanation ?? null,
              late: a.late === true,
            },
          }),
        ),
      ...pending.map((row): DayItem => ({ row, status: "pending" })),
      ...missed.map((row): DayItem => ({ row, status: "missed" })),
    ],
  };
}
