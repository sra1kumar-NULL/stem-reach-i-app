# Feedback Round (Dec 2026) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship the four items from the Dec 2026 feedback sheet: free feed navigation, question hints, a per-topic switch for the STEMRI default bank, and a "Past questions" area where students retake old questions and catch up on missed days.

**Architecture:** Four parts, merged in order A → B → C → D (D reuses A's `QuestionPager` and B's `hint` + `toStudentQuestionDto`). Every `core/` change is additive and optional, so student phones on the current build keep working. Each part's schema change ships in its own idempotent SQL file that is run by hand before that part's API deploy. Practice answers go in a new `practice_attempts` table and never touch `submissions`, streaks, SRS or reports.

**Tech Stack:** Node 22, Hono, Zod, Drizzle (Postgres/Supabase), Expo/React Native, `node:test` (`tsx --test` in `api/`), `api/src/api.integration.test.ts` (real Postgres via `TEST_DATABASE_URL`), browser e2e in `e2e/`.

**Spec:** The feedback sheet (5 rows, one empty), plus the product decisions below (made 2026-12-05). Revision 2 addresses the Senior Engineer review (approve with changes). Revision 3 addresses the Principal Engineer conditions (APPROVED WITH CONDITIONS: P-M1 no answer oracle, P-M2 roadmap/PR-08 alignment, P-M3 STEMRI predicate verified + single helper).

### Spec — the decisions

| # | Sheet item | Decision |
|---|---|---|
| A | Bug: "move around the questions … scroll button or next button" | **Free movement.** Remove the answer lock and Skip. Add Previous / Next and a numbered strip to jump to any card. Unanswered cards stay unanswered. Finish when every card is answered. |
| B | Feature: Show Hint | **Optional teacher field** `hint` (editor, CSV import, content JSON, export). A Show hint / Hide hint toggle appears only when a hint exists. It is hidden by default, and toggling never submits or changes progress. |
| C | Feature: STEMRI default questions teachers select/deselect | **Per-topic switch** "Include STEMRI questions", default **on**. Off = questions with `created_by IS NULL` in that topic are not served or counted. Teacher-written questions are unaffected. |
| D | Feature: past questions in profile + missed daily questions | **Practice only.** Students browse past days, retake questions, and answer a missed day's questions later. The API grades and stores attempts in `practice_attempts`. Streak, daily progress, SRS and teacher reports do not change. A day's `missed` count comes from daily submissions only. Practice shows separately as `practiced` (decision for review M8a). |

## Global Constraints

- `core/` contract changes are **additive only**: new response fields are `.optional()`, and new request fields are `.optional()` (AGENTS.md #3).
- Every boundary is validated with Zod: body, query, params (`uuidParam` for `:id` params) (#2).
- All SQL goes through Drizzle: builders, or `sql` templates with interpolated columns (#4).
- The student id comes from `c.var.user.id` only. No endpoint accepts `student_id`, `user_id` or `org_id` (#5).
- Migrations: `docs/migrations/2026-12-05-*.sql`. They are idempotent, run by hand in Supabase **before** that part's API deploy, and new tables get `ENABLE ROW LEVEL SECURITY` with no policies. Mirror each one in `api/test/schema.sql`. Existing integration test databases must be recreated, because `ensureSchema` only runs on an empty database.
- Limits: `hint` is 1–300 chars after trim, with no NUL. `PracticeDaysQuery.limit` is 1–60, default 30. A practice day shows at most `MAX_QUEUE` (30) questions.
- Mobile: touch targets ≥ 44 px, `accessibilityRole` + `accessibilityLabel` on every control, Nord tokens, ASCII quotes in copy.
- **Test rules (from the review):**
  - A test must fail before the change.
  - `fakeDb` echoes fixtures, so assert writes through `spyDb`. Task B2 adds a `.set()` recorder to it.
  - Put rules in pure functions and unit-test them.
  - Prove SQL filters either with rendered SQL (`new PgDialect().sqlToQuery(...)`) or with an `api.integration.test.ts` case.
  - Integration cases skip when `TEST_DATABASE_URL` is unset. The suite **truncates** its database, so run it on a throwaway container, as CI does (`podman run -d --rm --name stem-it -e POSTGRES_PASSWORD=postgres -p 55433:5432 postgres:16-alpine`, then `cd api && TEST_DATABASE_URL=postgresql://postgres:postgres@localhost:55433/postgres npx tsx --test "src/**/*.integration.test.ts"`). Never point it at the e2e database.
- Gates per part: `npm run typecheck`, `npm test`, `npm run verify`, `cd mobile && npm run lint`, plus the integration suite for B–D. Show the real output (#7).

## Review Focus

1. **A topic with STEMRI off and no teacher questions.** Target 0, normal empty feed, `enabled_question_count` 0. → C2 integration case.
2. **A past day the student wasn't eligible for** (other cohort, before their account existed, today, future, `before=2099-01-01`). Every case is a 404 or not listed, and nothing leaks. → `practiceEligibility` unit tests + D2 integration case.
3. **A forged or stale practice attempt** (today's set → 409; a question not in the day, archived or draft → 400). A practice POST never changes `submissions`, `streaks` or `review_states`. → D2 unit + integration.
4. **Hint clearing and old builds.** `PATCH {hint:null}` clears. A PATCH without `hint` keeps it. Whitespace-only, 301 chars or NUL → 400. → B1/B2 with the `spyDb.sets` recorder.
5. **Moving between cards** (30-card queue, strip jump away and back, stale auto-advance). An answered card stays answered, the count never goes up twice, and the strip never jumps on its own. → A1 pure tests + A2 manual/e2e.

---

## Part A — Free feed navigation (mobile only)

### Task A1: Queue navigation + answer memory

**Files:**
- Modify: `mobile/src/lib/feed-queue.ts`
- Test: `mobile/src/lib/feed-queue.test.ts`

**Interfaces:**
- Produces (A2 and D3 rely on these):
  - `FeedQueue = { order: readonly string[]; answered: Readonly<Record<string, true>> }` (the `skips` field is removed)
  - `stepIndex(q, from, dir: 1 | -1): number`: `from + dir` if in range, else `-1`
  - `nextTarget(q, current): number | 'finish' | null`: `'finish'` if `isComplete(q)`. Otherwise `current + 1` if in range, else `nextIndex(q, current)`, and `null` when that is `-1`
  - `interface StripItem { id: string; index: number; answered: boolean; current: boolean }`; `stripItems(q, current): StripItem[]`
  - `cardLabel(index: number, count: number): string` → `Card ${index + 1} of ${count}`. It **replaces** `positionLabel` (new name so a leftover call won't compile)
  - Removed: `MAX_SKIPS`, `skipCount`, `canSkip`, `skipCard`, `skippedRemaining`, `allRemainingSkipped`, `positionLabel`

- [ ] **Step 1: Rewrite the tests.**
  - Fix the imports.
  - In the "empty queue" test (L20-26), drop the `canSkip`/`allRemainingSkipped` asserts and keep the complete/`nextIndex` asserts.
  - Delete the skip tests (L32-97), but keep the `markAnswered` unknown-id assertion from L91-97 as its own test.
  - Replace the `positionLabel` test.
  - Add:

```ts
test('stepIndex stays in bounds', () => {
  const q = createQueue(['a', 'b', 'c']);
  assert.equal(stepIndex(q, 0, -1), -1);
  assert.equal(stepIndex(q, 0, 1), 1);
  assert.equal(stepIndex(q, 2, 1), -1);
});
test('nextTarget: forward, wrap to first unanswered, finish, or nothing', () => {
  const q = createQueue(['a', 'b', 'c']);
  assert.equal(nextTarget(q, 0), 1);
  assert.equal(nextTarget(q, 2), 0);
  const onlyC = markAnswered(markAnswered(q, 'a'), 'b');
  assert.equal(nextTarget(onlyC, 2), null);
  assert.equal(nextTarget(markAnswered(onlyC, 'c'), 2), 'finish');
});
test('stripItems marks answered and current; lists a 30-card queue', () => {
  const q = markAnswered(createQueue(['a', 'b', 'c']), 'a');
  assert.deepEqual(stripItems(q, 1), [
    { id: 'a', index: 0, answered: true, current: false },
    { id: 'b', index: 1, answered: false, current: true },
    { id: 'c', index: 2, answered: false, current: false },
  ]);
  assert.equal(stripItems(createQueue(Array.from({ length: 30 }, (_, i) => `q${i}`)), 29).length, 30);
});
test('markAnswered twice is a no-op (no double count)', () => {
  const q = markAnswered(createQueue(['a']), 'a');
  assert.equal(markAnswered(q, 'a'), q);
});
test('cardLabel is 1-based', () => assert.equal(cardLabel(2, 12), 'Card 3 of 12'));
```

- [ ] **Step 2: Run the tests and confirm they fail.** Run `cd mobile && node --experimental-strip-types --test src/lib/feed-queue.test.ts`. Expected: FAIL (missing exports).
- [ ] **Step 3: Implement it.**
- [ ] **Step 4: Run the tests again and confirm they pass.**
- [ ] **Step 5: Commit.** `feat(mobile): free-navigation helpers for the feed queue`

### Task A2: `QuestionPager`, `FeedNav`, and the feed screen

**Files:**
- Create: `mobile/src/components/student/feed-nav.tsx`, `mobile/src/components/student/question-pager.tsx`
- Modify: `mobile/src/app/(student)/index.tsx`, `mobile/src/components/question-card.tsx`, `mobile/src/components/coach-overlay.tsx:31`, `e2e/student.mjs:28-43`, `e2e/README.md`

**Interfaces:**
- Consumes: A1.
- Produces (D3 reuses these):
  - `type AnswerResult = Pick<SubmissionResponse, 'is_correct' | 'correct_option' | 'explanation'>`, exported from `question-card.tsx`. `onSubmit` returns `Promise<AnswerResult>`. A new prop `initialResult?: AnswerResult` (and `initialSelected?: number` for MCQs) makes the card mount already answered.
  - `QuestionCard` drops `onSkip`, `skipNote`, `questionNo` and `total`, and takes `label: string` (the meta line) instead.
  - `FeedNav({ items, onJump, onPrev, onNext, canPrev, nextKind: 'next' | 'finish' | 'none' })` is the bottom bar. The Previous and Next buttons are icon buttons labelled **"Previous card"** / **"Next card"** (so they never match the card's own "Next question"/"Finish" button or the coach's `/^Next/`). The strip is a horizontal `ScrollView` of 44 px dots, each labelled `Card ${n}${answered ? ', answered' : ''}` with `accessibilityState={{ selected: current }}`, and it auto-scrolls to the current dot.
  - `QuestionPager({ questions: QuestionDto[]; labelFor(q): string; onSubmit; onFinish(stats: {correct: number; attempted: number}): void; header?: ReactNode })` holds the queue, `results: Record<id, {result: AnswerResult; selected?: number}>`, `current`, `goTo`, `onScroll`, the web keyboard handler and `FeedNav`. Its rules:
    - `handleAnswered(id)` is a no-op if `isAnswered(queue, id)`.
    - `handleAdvance(id)` is a no-op unless `currentRef.current === queue.order.indexOf(id)`, so a stale auto-advance is ignored.
    - Keys: `const to = stepIndex(...); if (to >= 0) goTo(to)`.
    - The card's own Next/Finish button stays. It calls `handleAdvance`.

- [ ] **Step 0: Extract `QuestionPager` with no behaviour change first** (lock and Skip still work, and e2e passes). Commit it as `refactor(mobile): extract QuestionPager`, so D keeps the pager even if free navigation is reverted (principal minor 3). Steps 1–6 then change the behaviour.
- [ ] **Step 1: Build `FeedNav` and switch `QuestionPager` to free navigation:**
  - The list, `goTo`, `onScroll`, `itemHeight` from `onLayout`, `programmaticRef`, the keyboard listener and the swipe-cue recording (passed in as an `onSwipe` callback).
  - Delete the lock code: `locked`, `blocked()`, `shake`, the lock `hint`, the touch handlers, the wheel listener, `handleSkip`, `ordinals`, `skippedNote`.
  - Set `scrollEnabled` to always true.
- [ ] **Step 2: Make the feed screen use `QuestionPager`.** It keeps the header and the empty/done/error states, uses `labelFor = q => \`${sectionLabel(q.section_id)} · ${cardLabel(i, n)}\``, and `onFinish` routes to the summary. The header stays the server `answered/total` ("3/15"). The card label is per-session "Card 1 of 12": the card number is its place in today's remaining queue, and the header counts toward the daily target.
- [ ] **Step 3: Update the coach copy** to `'Swipe up or tap Next card to move between questions. Answer them all to finish.'` (the title stays).
- [ ] **Step 4: Update e2e (`student.mjs:28-43`).**
  - Replace the "Answer first" and lock checks with three checks: swiping an unanswered card moves it (`listTop() > 0`); tapping the "Card 1" dot returns (`listTop() === 0`) and the card still shows the answered state after a jump away and back.
  - Change the L29 "Question 1 of 15" assertion to `/Card 1 of/`.
  - Change "answer lock" to "free navigation" in the README table.
- [ ] **Step 5: Check manually on web and Android.**
  - With 10+ cards the strip scrolls. Previous on card 1 is disabled.
  - Answer card 1, jump to card 8 and back: card 1 is still answered, and the header increased by exactly 1.
  - Answer a no-explanation card, then tap another dot within 1.8 s: you stay where you tapped.
  - Finish shows only when everything is answered. TalkBack reads "Card 3, answered".
- [ ] **Step 6: Run the gates and commit.** `fix(mobile): let students move freely between feed questions`

---

## Part B — Hints

### Task B1: `hint` in core, schema and migration

**Files:**
- Modify: `core/src/contracts.ts`, `core/src/db/schema.ts`, `api/test/schema.sql`, `api/src/lib/schema-check.ts`, `api/src/lib/schema-check.test.ts:39`, `docs/DEPLOY.md:235`
- Create: `docs/migrations/2026-12-05-question-hints.sql`
- Test: `core/src/contracts.test.ts`

**Interfaces:**
- Produces:
  - `HINT = z.string().trim().min(1).max(300).refine(noNul, NUL_MSG)`
  - `AuthoredQuestion.hint: HINT.optional()` (seed, create and import inherit it)
  - `QuestionDto.hint` and `TeacherQuestionDto.hint`: `z.string().nullable().optional()`
  - `UpdateQuestionRequest.hint: HINT.nullable().optional()`
  - schema `hint: text("hint")`
  - `MIGRATION_HINT = "docs/migrations/"`, with `formatMissingMessage` reading "Run every SQL file in docs/migrations/ (oldest first; all are idempotent) in the Supabase SQL editor, then redeploy/restart."

- [ ] **Step 1: Write the failing tests.**

```ts
test('hint: optional, trimmed, 1-300 chars, no NUL', () => {
  const base = { type: 'flashcard', text: 'Q', answer: 'A', explanation: 'E' };
  assert.equal(SeedQuestion.parse({ ...base, hint: '  think volts  ' }).hint, 'think volts');
  assert.ok(SeedQuestion.safeParse(base).success);
  for (const bad of ['   ', 'x'.repeat(301), 'a\u0000b']) assert.equal(SeedQuestion.safeParse({ ...base, hint: bad }).success, false);
});
test('UpdateQuestionRequest accepts hint: null to clear', () => assert.equal(UpdateQuestionRequest.parse({ hint: null }).hint, null));
test('QuestionDto keeps hint and still parses without it', () => {
  const q = { id: UUID, section_id: UUID, type: 'mcq', question_text: 'Q', options: ['a','b','c','d'], answer: null };
  assert.equal(QuestionDto.parse({ ...q, hint: 'h' }).hint, 'h');
  assert.ok(QuestionDto.safeParse(q).success);
});
```

  Update `schema-check.test.ts:39` to expect `/docs\/migrations\//`.
- [ ] **Step 2: Run the tests and confirm they fail.** Run `npm test -w core && npm test -w api`.
- [ ] **Step 3: Implement it.** Migration: `ALTER TABLE questions ADD COLUMN IF NOT EXISTS hint text NULL;`.
- [ ] **Step 4: Run the tests again and confirm they pass, then run `npm run typecheck`.**
- [ ] **Step 5: Commit.** `feat(core): optional question hint`

### Task B2: API reads and writes `hint`

**Files:**
- Modify: `api/src/test-spy.ts`: record `.set(...)` args in a `sets` array, as `values` does
- Create: `api/src/lib/student-question-dto.ts`: `toStudentQuestionDto(row, isReview?: boolean): QuestionDto`, moved out of `feed.ts:70-80`, and adding `hint: row.hint ?? null`
- Modify: `api/src/routes/feed.ts` (use it), `api/src/lib/question-dto.ts` (`hint`), `api/src/routes/questions.ts` (create `.values` ~L93), `api/src/lib/question-revisions.ts` (`EditableQuestion` L16-28, `editableOf` L30-44, `toSnapshot`, the Zod snapshot `hint: z.string().nullable().optional()`, `fromSnapshot` → `hint ?? null`, and the `.set` in `applyQuestionEdit` L172-188), `api/src/routes/questions.ts` PATCH merge (`hint: patch.hint === undefined ? cur.hint : patch.hint`), `api/src/routes/questions-io.ts` (import ~L134, export ~L192 writes `hint` only when non-null), `scripts/src/seed.ts` (~L96)
- Test: `api/src/routes/questions.round2.test.ts`, `api/src/routes/questions-io.test.ts`, `api/src/lib/question-dto.test.ts`, new `api/src/lib/student-question-dto.test.ts`, `api/src/api.integration.test.ts`

- [ ] **Step 1: Write the failing tests.**
  - With `spyDb`: PATCH `{hint:null}` → `sets[0].args.hint === null`. PATCH `{text:'x'}` on a row with `hint:'old'` → `sets[0].args.hint === 'old'`. PATCH with a 301-char hint → 400.
  - Create → `values[0].args.hint === 'h'`.
  - `toStudentQuestionDto({...row, hint:'h'}).hint === 'h'`.
  - Import → the inserted values carry `hint`. Export JSON has no `hint` key for a null hint.
  - Integration: create with a hint → `GET /feed/today` shows it; PATCH null → it is gone; restoring the pre-edit revision brings it back.
- [ ] **Step 2: Run the tests and confirm they fail.** Run `npm test -w api`.
- [ ] **Step 3: Implement it.**
- [ ] **Step 4: Run the tests again and confirm they pass.** Run `npm test -w api` and the integration suite.
- [ ] **Step 5: Commit.** `feat(api): store, serve, import and export question hints`

### Task B3: Hint in the editor, CSV import and the card

**Files:**
- Modify: `mobile/src/lib/question-editor.ts` (`LIMITS.hint = 300`, form field, `validate`, create body omits a blank hint, patch sends `hint: null` when an existing hint is cleared, `FieldKey`/error mapping), `mobile/src/app/(teacher)/questions/edit.tsx` (optional "Hint" field under Explanation; placeholder `"Optional - a clue that doesn't give the answer away"`), `mobile/src/lib/question-import.ts` (optional `hint` column), `mobile/src/app/(teacher)/import.tsx` (column help, if listed there), `mobile/src/components/question-card.tsx`, `mobile/src/components/question-editor/preview-panel.tsx`, `content/ch12.json` (hints on 3–5 questions)
- Test: `mobile/src/lib/question-editor.test.ts`, `mobile/src/lib/question-import.test.ts`

**Interfaces:**
- Produces: a `QuestionCard` toggle "Show hint" / "Hide hint" (`accessibilityRole="button"`, `accessibilityState={{ expanded }}`). It renders only when `question.hint?.trim()`, and its state is local to the card. It sits on the MCQ body and the flashcard front face, outside every option `Pressable`.

- [ ] **Step 1: Write the failing tests.**
  - Editor: a 301-char hint → `validate(...).hint` is set. A blank hint is valid and absent from the create body. Clearing an existing hint → the patch has `hint: null`.
  - Import: the `hint` column → `row.hint === 'h'`. A 301-char hint → error `hint is 301 characters (max 300)`. A missing column is fine.
- [ ] **Step 2: Run the tests and confirm they fail.** Run `cd mobile && npm test`.
- [ ] **Step 3: Implement it.**
- [ ] **Step 4: Run the tests again and confirm they pass, then check manually.** Toggle the hint twice, answer, and confirm that progress and the answer are unaffected. Check that the preview shows the hint.
- [ ] **Step 5: Run the gates (incl. `npm run verify`) and commit.** `feat(mobile): show/hide hints and author them`

---

## Part C — Per-topic STEMRI switch

### Task C1: Contract, schema, endpoint, syllabus

**Files:**
- Modify: `core/src/db/schema.ts` (`sections.includeDefault: boolean("include_default").notNull().default(true)`), `core/src/contracts.ts` (`UpdateSectionRequest.include_default: z.boolean().optional()`, `SectionDetailDto.include_default` and the syllabus section `include_default`: `z.boolean().optional()`, the syllabus section `default_question_count: z.number().int().optional()`), `api/src/routes/catalog.ts` (PATCH `.set`, `sectionDto`), `api/src/routes/syllabus.ts`, `api/test/schema.sql`, `docs/04-LLD.md`
- Create: `docs/migrations/2026-12-05-section-default-bank.sql`, `docs/ADR/0002-stemri-default-bank.md`. The ADR records:
  - STEMRI = `created_by IS NULL`, defined only in `isDefaultBank()`. Moving to an explicit column later (staff imports, PR-14 AI cards, a cross-org bank) is a one-helper change plus a backfill.
  - Teacher edits keep a question STEMRI.
  - The switch is per section, school-wide, and any teacher can flip it. If PR-01 makes the catalog a shared cross-org bank, the flag moves to `org_section_settings(org_id, section_id, include_default)`, seeded from this column.
  - Consequence: turning it off also recomputes *historical* targets (past participation, past-day `missed`). This is the same debt archiving already has; the real fix is to record served questions (V2 backlog).
- Modify: `docs/06-FEATURE-PLAN.md` PR-01: add a note on `sections.include_default`, and renumber its reserved "ADR-0002 (org scope)" to **ADR-0004** (P-M2).
- Test: `api/src/routes/catalog.test.ts` (with `spyDb`), `api/src/api.integration.test.ts`

**Interfaces:**
- Produces:
  - `isDefaultBank(): SQL` = `isNull(questions.createdBy)`, exported from `api/src/lib/reviews.ts` in this task. It is the only place the STEMRI predicate is written; syllabus `default_question_count` uses it, as do C2's helpers.
  - `PATCH /api/sections/:id { include_default }` (teacher only) → `SectionDetailDto` with `include_default`.
  - Syllabus `default_question_count` = enabled, published questions with `created_by IS NULL`, ignoring the switch. `enabled_question_count` respects it, using `eq(sections.includeDefault, true)` directly because syllabus already joins `sections`.

- [ ] **Step 0 (gate before C is *deployed*, P-M3):** the owner runs this read-only query on production and confirms that every STEMRI default question has `created_by IS NULL` (that no default content was loaded through the in-app CSV import, which stamps the teacher): `select (created_by is null) as stemri, p.full_name, count(*) from questions q left join profiles p on p.id = q.created_by group by 1, 2 order by 1, 2;`. If default content was imported by staff, stop and decide a backfill before shipping C.
- [ ] **Step 1: Write the failing tests.**
  - Catalog: PATCH `{include_default:false}` → `sets[0].args.includeDefault === false`. A student → 403. `'no'` → 400.
  - Integration (syllabus describe ~L936): switch off on a section with 4 STEMRI + 2 teacher questions → `enabled_question_count: 2, default_question_count: 4, include_default: false`.
- [ ] **Step 2: Run the tests and confirm they fail.**
- [ ] **Step 3: Implement it.** Migration: `ALTER TABLE sections ADD COLUMN IF NOT EXISTS include_default boolean NOT NULL DEFAULT true;`.
- [ ] **Step 4: Run the tests again and confirm they pass (unit + integration).**
- [ ] **Step 5: Commit.** `feat: per-topic switch for STEMRI default questions`

### Task C2: One servable rule, applied everywhere

**Files:**
- Modify: `api/src/lib/reviews.ts`, `api/src/lib/progress.ts:58`, `api/src/routes/activations.ts:21`
- Test: `api/src/lib/reviews.test.ts` (new), `api/src/api.integration.test.ts`

**Interfaces:**
- Produces, in `reviews.ts`:
  - `servableBaseWhere(): SQL` = `enabled AND status='published' AND (NOT isDefaultBank() OR questions.section_id IN (select id from sections where include_default))`. The subquery is uncorrelated `inArray(questions.sectionId, <drizzle subselect>)`, which Postgres evaluates once as a hashed SubPlan (principal minor 1).
  - `servableWhere(pref)` = `servableBaseWhere()` AND the language filter
  - `servableJoin()`, moved here from `activations.ts` and exported = `questions.section_id = sections.id AND enabled AND published AND (NOT isDefaultBank() OR sections.include_default)`
  - `targetsByPref` uses `servableBaseWhere()`
  - The submissions accept check (`submissions.ts:186`) stays as it is (answers already loaded on a phone may still submit). The teacher export stays as it is.

- [ ] **Step 1: Write the failing tests.**
  - `reviews.test.ts` renders `servableWhere('en')` and `servableJoin()` with `new PgDialect().sqlToQuery`, and asserts that the SQL contains `"include_default"`, `"created_by" is null`, and the qualified `"questions"."section_id"`.
  - Integration: with the switch off on a section, check that:
    - the feed serves only teacher questions;
    - `progress.total` drops;
    - the activation `question_count` and the reports target drop;
    - a section with only STEMRI questions gives an empty feed;
    - turning the switch back on restores everything.
- [ ] **Step 2: Run the tests and confirm they fail.**
- [ ] **Step 3: Implement it.**
- [ ] **Step 4: Run the tests again and confirm they pass (unit + integration).** If a Postgres is available, attach `EXPLAIN ANALYZE` of the feed's new-card query, before and after, to the PR.
- [ ] **Step 5: Commit.** `feat(api): serve STEMRI questions only where the topic allows them`

### Task C3: Teacher switch in the topic sheet

**Files:**
- Modify: `mobile/src/app/(teacher)/catalog.tsx`, the topic edit sheet (`updateSection(topic.id, { section_no, name })` ~L544)

**Interfaces:**
- Consumes: C1.
- Produces: a `Switch` row "Include STEMRI questions" with the sub-label `${default_question_count} STEMRI · ${enabled_question_count} served`. It saves immediately and refetches the syllabus afterwards (the PATCH has no counts). On error it rolls back with a toast. It has `accessibilityRole="switch"`. It is **hidden** when `include_default === undefined` (an older API would 400 on the strict schema) or when `default_question_count === 0`.

- [ ] **Step 1: Implement it.**
- [ ] **Step 2: Check manually.** Toggling it off drops the topic card's count on teacher home; toggling it on restores it.
- [ ] **Step 3: Run the gates and commit.** `feat(mobile): STEMRI switch in the topic sheet`

---

## Part D — Past questions & missed days (practice only)

### Task D0: Extract the cohort gate (refactor only)

**Files:**
- Create: `api/src/lib/cohort.ts` (`inCohort(cohorts: string[], classSection: string | null): boolean`, which is `true` when `cohorts` is empty) + `cohort.test.ts`
- Modify: `feed.ts`, `submissions.ts`

- [ ] **Step 1: Write the tests.** `inCohort([], null)` → true; `(['10A'],'10A')` → true; `(['10A'],'10B')` → false; `(['10A'],null)` → false. They fail because the module is missing.
- [ ] **Step 2: Implement it, switch both routes over, and confirm the existing feed and submissions tests pass unchanged.**
- [ ] **Step 3: Commit.** `refactor(api): share the cohort gate`

### Task D1: Contract, table, pure rules

**Files:**
- Modify: `core/src/contracts.ts` (a "Practice" section), `core/src/db/schema.ts`, `api/test/schema.sql`, `docs/04-LLD.md`
- Create: `docs/migrations/2026-12-05-practice-attempts.sql`, `docs/ADR/0003-practice-attempts.md`. The ADR says that practice lives apart from `submissions`, and that this is a subset of PR-08 with no XP, SRS, streak or org_id. It states PR-08's forward migration word for word: `ALTER TABLE practice_attempts ADD COLUMN mode text NOT NULL DEFAULT 'past_day'; ALTER TABLE practice_attempts ALTER COLUMN daily_set_id DROP NOT NULL; CREATE INDEX ... (student_id, mode, attempted_at);`.
- Modify: `docs/06-FEATURE-PLAN.md` (P-M2):
  - PR-01: add `practice_attempts` to the constant-default `org_id` list.
  - PR-08: rewrite it as *extending* `practice_attempts` with the migration above, never creating it.
  - Q15: practice has no streak effect in `past_day` mode, and PR-08 decides for its own modes.
- Create: `api/src/lib/practice.ts` + `practice.test.ts`
- Test: `core/src/contracts.test.ts`

**Interfaces:**
- Produces:
  - Table `practice_attempts`:
    - `id uuid pk`
    - `student_id → profiles ON DELETE CASCADE`, `question_id → questions` (default **RESTRICT**: a question with practice history must be archived, not deleted; the existing 23503 catch in `questions.ts` maps the error to `question_in_use`, so add a test for that), `daily_set_id → daily_sets ON DELETE CASCADE`
    - `selected_option smallint null`, `self_eval text null CHECK (self_eval IN (<6 SELF_EVAL values>))`, `CHECK ((selected_option IS NULL) <> (self_eval IS NULL))`
    - `is_correct boolean not null`, `attempted_at timestamptz default now()`
    - indexes `(student_id, daily_set_id)` and `(question_id)`
  - `PracticeDaysQuery = { before?: ISO_DATE; limit: z.coerce.number().int().min(1).max(60).default(30) }`
  - `PracticeDayDto = { daily_set_id; date: ISO_DATE; answered; total; missed; practiced }` (ints ≥ 0)
  - `PracticeDaysResponse = { days; next_before: string | null }`
  - `PRACTICE_STATUS = z.enum(['correct', 'wrong', 'missed'])`; `PracticeQuestionDto = QuestionDto.extend({ status: PRACTICE_STATUS })`
  - `PracticeDayResponse = { daily_set_id; date; questions: PracticeQuestionDto[] }`
  - `PracticeAttemptRequest = SubmissionRequest` (re-exported under the new name)
  - `PracticeAttemptResponse = { is_correct; correct_option: 0..3 | null; explanation: string | null }`
  - in `api/src/lib/practice.ts`:
    - `practiceEligibility(i: { setDate: string; today: string; joinedOn: string; cohorts: string[]; classSection: string | null }): 'ok' | 'today' | 'not_found'`. The order is: `setDate === today` → `'today'`; `setDate > today` or `setDate < joinedOn` or `!inCohort` → `'not_found'`; else `'ok'`.
    - `summarizeDays(sets: {id; date}[], sectionsBySet: Map<setId, sectionId[]>, targetBySection: Map<sectionId, number>, answered: Map<\`${setId}:${sectionId}\`, number>, practiced: Map<setId, number>): PracticeDayDto[]`. Here `total = Σ target`, `answered = Σ min(answered, target)` and `missed = Σ max(0, target − answered)`, per section.
    - `pickMissed(targetBySection, answeredBySection, pool: QuestionRow[], cap = MAX_QUEUE): QuestionRow[]`: per section, the first `target − answered` rows in pool order, capped at `cap` in total.

- [ ] **Step 1: Write the failing tests.**

```ts
const elig = (o = {}) => practiceEligibility({ setDate: '2026-12-01', today: '2026-12-05', joinedOn: '2026-11-01', cohorts: [], classSection: '10A', ...o });
test('practiceEligibility: every branch', () => {
  assert.equal(elig(), 'ok');
  assert.equal(elig({ setDate: '2026-12-05' }), 'today');
  assert.equal(elig({ setDate: '2026-12-06' }), 'not_found');
  assert.equal(elig({ joinedOn: '2026-12-02' }), 'not_found');
  assert.equal(elig({ cohorts: ['10B'] }), 'not_found');
});
test('summarizeDays: per-section clamp (one over target, one under)', () => {
  const [d] = summarizeDays([{ id: 'S1', date: '2026-12-01' }], new Map([['S1', ['A', 'B']]]),
    new Map([['A', 5], ['B', 5]]), new Map([['S1:A', 7]]), new Map([['S1', 2]]));
  assert.deepEqual([d.total, d.answered, d.missed, d.practiced], [10, 5, 5, 2]);
});
test('pickMissed fills remaining targets in pool order, capped', () => {
  const pool = [row('q1', 'A'), row('q2', 'A'), row('q3', 'B'), row('q4', 'A')];
  assert.deepEqual(pickMissed(new Map([['A', 3], ['B', 1]]), new Map([['A', 1]]), pool).map((q) => q.id), ['q1', 'q2', 'q3']);
  assert.equal(pickMissed(new Map([['A', 3]]), new Map(), pool, 2).length, 2);
});
```

  Add contract tests: `PracticeDaysQuery.parse({}).limit === 30`; `limit: 61` fails.
- [ ] **Step 2: Run the tests and confirm they fail.**
- [ ] **Step 3: Implement it.**
- [ ] **Step 4: Run the tests again and confirm they pass.**
- [ ] **Step 5: Commit.** `feat: practice-attempt contract, table and rules`

### Task D2: Practice routes

**Files:**
- Modify: `api/src/test-utils.ts`: `harness(routes, role, id, profile?: Partial<Profile>)` merges the override into the fake profile (e.g. `classSection`, `createdAt`, `questionLanguage`)
- Create: `api/src/routes/practice.ts`; mount it as `api.route("/practice", practice.routes(ctx))` in `app.ts`
- Test: `api/src/routes/practice.test.ts`, `api/src/api.integration.test.ts`

**Interfaces:**
- Consumes: D0, D1, `servableWhere`, `targetsBySection`, `toStudentQuestionDto`, `FailureLimiter`.
- Produces (all `requireRole("student")`; the student is always `c.var.user`; `joinedOn = todayInTz(ctx.timezone, profile.createdAt)`):
  - **`GET /api/practice/days?before&limit`** → `PracticeDaysResponse`.
    - Sets have `set_date < min(today, before ?? today)` and `set_date >= joinedOn`.
    - The cohort filter is in SQL: `notExists(cohorts of set) OR exists(cohort = profile.classSection)`, using Drizzle `exists`/`notExists`.
    - Newest first; it fetches `limit + 1`, and `next_before` is the last returned date when there was an extra row, else `null`.
    - It always runs the same five queries: sets; set sections (`inArray`); `targetsBySection(union, pref)`; answered per `(set, section)` (submissions ⋈ questions ⋈ `daily_set_sections` on `(daily_set_id, section_id)`, grouped); distinct practiced questions per set.
  - **`GET /api/practice/days/:setId`** (`uuidParam`) → `PracticeDayResponse`, or 404 `day not found` when the set doesn't exist or `practiceEligibility` is not `'ok'` (today's set included).
    - Questions are the student's submissions in that set, **filtered by `servableWhere(pref)`**, so archived, draft or switched-off questions drop out. Their status is `is_correct === true ? 'correct' : 'wrong'` (null → wrong).
    - Then `pickMissed` over servable, unanswered questions of the set's sections, ordered by `questions.id`, with status `missed`. **Sections in today's set for this student** (today's `daily_set_sections` when today's set exists and the student is `inCohort`) are left out of the missed candidates. Otherwise practice would reveal today's feed answers (P-M1). Answered (correct/wrong) questions stay, because their grade was already revealed at submit time. `summarizeDays` gets the same exclusion so the counts match.
    - Every question goes through `toStudentQuestionDto`, so there is never a `correct_option` or `explanation`.
  - **`POST /api/practice/attempts`** (`PracticeAttemptRequest`) → `PracticeAttemptResponse`.
    - An unknown set → 404. Eligibility `'today'` → `HttpError(409, "practice_today", "Today's questions are on your feed")`. `'not_found'` → 404.
    - The question must be in the list the day view would return; the same function `dayQuestions(ctx, user, set)` is shared by both routes. Otherwise 400 `question is not part of this day`.
    - Grading follows `submissions.ts`.
    - Rate limit: `FailureLimiter({ max: 300, windowMs: 3_600_000 })` keyed by the student id, recording each attempt; when over → 429 with `Retry-After`, as in `students.ts:96-103`.
    - It does **exactly one insert into `practice_attempts`**.

- [ ] **Step 1: Write the failing tests.**
  - Unit (`spyDb` + `harness` with a profile override; dates built from `todayInTz(ctx.timezone)` at runtime):
    - days maps the fixture rows through `summarizeDays`, and `limit + 1` rows → `next_before` set;
    - `limit=61` → 400;
    - day: today's set → 404; a bad uuid → 400; no `correct_option` key on any question;
    - attempts: a correct MCQ → `{is_correct:true, correct_option:2}`; today's set → 409 code `practice_today`; a question not in the day → 400; a teacher → 403;
    - a successful attempt records exactly one `values` call (on `practice_attempts`) and no `sets`;
    - the 301st attempt in an hour → 429.
  - Integration (new `describe("practice")`):
    - backdate the student's `profiles.created_at`;
    - insert past `daily_sets` + `daily_set_sections` and a 10B-only cohort set;
    - insert 1 submission directly.
    - Then check that:
      - days lists the eligible set with `missed: 4` and omits the 10B set and the pre-join set;
      - with `limit=1` and the 10B set newest, the eligible older day is still reachable through `next_before`;
      - archiving the answered question removes it from the day view and its POST → 400;
      - a section active yesterday (missed) **and** today: the missed list leaves that section out, and a POST on one of its unanswered questions → 400 (P-M1);
      - one POST leaves the `submissions`, `streaks` and `review_states` counts unchanged and makes `practiced: 1`.
- [ ] **Step 2: Run the tests and confirm they fail.**
- [ ] **Step 3: Implement it.**
- [ ] **Step 4: Run the tests again and confirm they pass (unit + integration).**
- [ ] **Step 5: Commit.** `feat(api): past days and practice attempts for students`

### Task D3: Past questions screens

**Files:**
- Create: `mobile/src/api/practice.ts` (`getPracticeDays(before?)`, `getPracticeDay(setId)`, `submitPracticeAttempt(body)`), `mobile/src/lib/practice.ts` + `practice.test.ts`, `mobile/src/app/(student)/past.tsx`, `mobile/src/app/(student)/practice.tsx` (`?set=<id>`)
- Modify: `mobile/src/app/profile.tsx` "My space" (~L302): a student-only row "Past questions" with the hint "Retake old questions and catch up on missed days"; `mobile/src/app/(student)/index.tsx` `escapeHatches`: a "Past questions" pill; `e2e/stack.sh` or `e2e/student.mjs` setup: seed one past missed day (backdated `created_at`, a past set + sections) through `dbq`

**Interfaces:**
- Consumes: D2, A2's `QuestionPager`/`AnswerResult`.
- Produces:
  - `splitDays(days): { missed: PracticeDayDto[]; done: PracticeDayDto[] }`, which keeps order
  - `dayLabel(d): string`: `"Missed 3 of 8"`, plus `" · practised 2"` when `practiced > 0`; or `"8 of 8 done"` when `missed === 0`.

- [ ] **Step 1: Write the failing tests.** `splitDays` keeps order and splits on `missed > 0`. `dayLabel({total:8, answered:5, missed:3, practiced:0})` → `'Missed 3 of 8'`; `practiced:2` → `'Missed 3 of 8 · practised 2'`; `{total:8, answered:8, missed:0}` → `'8 of 8 done'`.
- [ ] **Step 2: Run the tests and confirm they fail.** Run `cd mobile && npm test`.
- [ ] **Step 3: Implement it.**
  - `past.tsx`: a "Missed days" section, then "All past days"; rows show the date + `dayLabel`; "Load more" through `next_before`; loading, error and empty states ("No past days yet").
  - `practice.tsx`: the header "Practice · {date}" with the sub-line "Practice doesn't change your streak or scores"; `QuestionPager` with `labelFor` = status chip text ("Missed" / "Got it wrong" / "Got it right") + `cardLabel`; `onSubmit` → `submitPracticeAttempt`; `onFinish` → a "Day done" state with "Back to past questions". Reopening a day starts fresh.
- [ ] **Step 4: Run the tests again and confirm they pass, then check manually.** Go Profile → Past questions → missed day → answer → back. The row shows "practised 1", and the feed streak and teacher reports are unchanged.
- [ ] **Step 5: Run the gates and add e2e.** With the seeded day, the "Missed days" heading and one row are visible, and the day opens with a card. Commit: `feat(mobile): past questions and missed days`

---

## Rollout, risks and rollback

- **Order per part:** that part's SQL in Supabase → API deploy → app release. The startup schema check refuses to boot an API that is missing columns, so a skipped migration takes down the **whole API**, not just the feature. Say this in `docs/DEPLOY.md` (B1).
- **Old installed app:** gets the new optional fields (Zod strips unknown keys) and never calls `/practice`. No forced update is needed.
- **Mid-day STEMRI toggle:** today's target is recomputed and the header clamps it. Answers already loaded still submit. STEMRI flashcards in a student's SRS pause while their topic is off. Accepted.
- **Rollback:** every DDL change is additive. Revert the API and the new columns/table are ignored. To undo C without a deploy: `UPDATE sections SET include_default = true;`.

## Out of scope

- Org scoping of the switch and of practice (waits for PR-01).
- Practice updating SRS, XP or streaks (PR-08).
- Teacher reports of practice activity.
- A per-question STEMRI picker or badge.
- Auto-generated hints.
- Sheet row 5 (empty; ask the owner).

## Resolved review questions

1. No `mode` column now. `daily_set_id NOT NULL` is right for this scope, and PR-08 can add a nullable `mode` later (recorded in ADR-0003).
2. A missed day is rebuilt from current servability. This is acceptable for practice because archived, draft and switched-off questions are now filtered out (M5). Recording served questions is deferred.
