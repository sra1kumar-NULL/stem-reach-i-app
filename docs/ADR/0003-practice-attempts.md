# 0003 — Practice attempts live apart from daily submissions

Status: **Accepted** · Date: 2026-12-05 · Supersedes: nothing · Superseded in part by: [0004](0004-pending-late-answers.md)
(inside the 7-day window late answers to pending questions now count; this ADR still governs older days,
the practice table, its endpoints, rate limit and the today exclusion)

## Context

Students asked to see past days' questions, retake them, and answer the questions of a day they
missed. `submissions` cannot hold this: it is unique on `(student, question, set)` and replays the
stored grade, a new answer is only accepted for **today's** set, and every report, streak and
accuracy figure reads it. The product decision (2026-12-05) is that retakes and late answers are
**practice only**: graded by the API, but with no effect on streaks, daily progress, spaced
repetition or teacher reports.

## Decision

- A new table `practice_attempts (id, student_id, question_id, daily_set_id NOT NULL,
  selected_option, self_eval, is_correct, attempted_at)`, RLS on with no policies. One row per attempt;
  retakes are unlimited.
- `question_id` is RESTRICT (a question with practice history must be archived, not deleted, the same
  rule as submissions). Student and daily set are CASCADE.
- Endpoints under `/api/practice` (student only, student id from the token):
  `GET /days` (past days the student was eligible for, with `answered / total / missed / practiced`),
  `GET /days/:setId` (the day's answered and missed questions, no answer key),
  `POST /attempts` (grade + one insert into `practice_attempts`, nothing else).
- Eligibility: past days only (today's set is on the feed: 409 `practice_today`), on or after the day
  the student's account was created, and only days whose cohort includes the student. Anything else is
  the same 404.
- A day's missed questions are rebuilt from **current** servability (min(5, servable) per topic,
  ordered by question id so a day shows the same questions each time). Archived, draft and STEMRI-off
  questions are not listed, but every answer the student gave that day still counts toward its topic,
  so a later archive or STEMRI switch never turns a completed day into a missed one.
- Topics that are also in **today's** set (as this student sees it) are left out of the day entirely,
  answered questions included: an MCQ answered on an earlier day can be served again today, and a
  practice attempt would otherwise grade it.
- This is a subset of feature plan PR-08: no XP, no SRS, no streak, no `org_id` yet.

## Consequences

- PR-08 must **extend** this table, never create it. Its forward migration, verbatim:

  ```sql
  ALTER TABLE practice_attempts ADD COLUMN mode text NOT NULL DEFAULT 'past_day';
  ALTER TABLE practice_attempts ALTER COLUMN daily_set_id DROP NOT NULL;
  CREATE INDEX idx_practice_attempts_student_mode ON practice_attempts (student_id, mode, attempted_at);
  ```

  PR-01 adds `org_id` to it like every other business table.
- Teacher reports stay trustworthy: they read `submissions` only.
- Historical `missed` counts move when the catalog changes (archiving, the STEMRI switch). Recording
  which questions the feed served would fix that; it is deferred (V2 backlog).
- Attempts are rate limited per student (300/hour) because each one returns the correct answer and
  writes a row.
- **Accepted risk:** the today exclusion is evaluated when the student asks. A student can practise a
  past topic in the morning and meet the same MCQ later if a teacher re-activates that topic (that day
  or later), or if it is on another class's feed today. Past-day submissions already reveal answers the
  same way; the real fix (excluding practised/seen MCQs from the feed's top-up) changes how many
  questions a topic can serve, so it is left for the feed-history work in the V2 backlog.
- The per-process limiter multiplies with replicas and resets on restart; it bounds write volume only
  (each attempt returns the answer anyway). A shared limiter and a retention rule for
  `practice_attempts` come before scaling out.
