/**
 * DB-backed loaders for past days (practice, ADR-0003). The pure rules live in
 * lib/practice.ts; these functions read rows and hand them over, so every
 * route that asks "what does this past day hold for this student" shares them.
 */
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { dailySetSections, dailySets, questions, submissions, type Profile } from "@stemreach/core/db/schema";
import { todayInTz, type PracticeStatus } from "@stemreach/core";
import { cohortVisibleSql } from "./cohort.js";
import { notFound, type AppContext } from "./http.js";
import { pickMissed, practiceEligibility, practiceSections } from "./practice.js";
import { sectionTarget } from "./progress.js";
import { servableWhere } from "./reviews.js";

type QuestionRow = typeof questions.$inferSelect;
export type DaySet = { id: string; setDate: string };
export type DayItem = { row: QuestionRow; status: PracticeStatus };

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
 * row, so the same 404) and decides whether it may be practised.
 * Reads: the set.
 */
export async function loadDay(ctx: AppContext, profile: Profile, setId: string, today: string) {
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
export async function dayQuestions(ctx: AppContext, profile: Profile, studentId: string, set: DaySet, today: string): Promise<DayItem[]> {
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
