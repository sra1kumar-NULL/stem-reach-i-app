# 0004 — Pending questions: late answers count, within a week

Status: **Proposed** · Date: 2026-12-06 · Supersedes: [0003](0003-practice-attempts.md) in part · Superseded by: nothing

## Context

ADR-0003 made every answer to a past day practice only. Students asked to stop early and finish a
day later; the product decision (2026-12-06) is that a day's unanswered questions stay **pending**
and count when answered later, marked late. A student Calendar (review + practise) replaces Past
questions, and teachers get a read-only list of a day's questions.

The feed does not record what it served: it re-samples on every open, and per-student set freezing
is V2 backlog item 4. Freezing now would rewrite `GET /api/feed/today`, the hottest path, during the
pilot (one school, small pools of 10–15 questions per topic).

## Decision

- **What counts is a submission; a submission counts.** A late answer is an ordinary `submissions`
  row on the past set: same unique key, same idempotent replay, same transaction (insert + SRS +
  streak). `practice_attempts` keeps everything that never counts.
- **Window.** A past day is open for late answers while `0 < today - set_date <= PENDING_DAYS` (7,
  school timezone). Older days keep ADR-0003 behaviour exactly (practice only, all `missed`).
- **Pending is derived, not recorded.** One pure classifier over the student's whole window
  (`classifyWindow` in `api/src/lib/practice.ts`), fed by one loader (`loadWindow`), decides per day
  and practised topic: `target = min(5, servable)`, `remaining = target − answered in that set`;
  pending = the next `remaining` questions that are unanswered in that set and **unseen** (never
  answered in any set, never practised), allocated oldest day first so no question is pending on two
  days; any shortfall is `missed`. A day's missed list (what it offers for practice) prefers
  questions not pending on any window day, so it is practisable now. Topics on today's feed are left out, as in ADR-0003. The day list,
  the day view, the practice refusal and the late-answer check in `POST /api/submissions` all call it.
- **Late-answer check.** A new answer for a past set is accepted only if the set is visible to the
  student's class, on or after they joined, inside the window, and the question is pending on it now.
  Otherwise 404 (not found / before join / future / other class, one identical body: "daily set not
  found", so the past-set eligibility checks never tell these cases apart), 409 `day_expired`, or 409 `not_pending`. The
  due-review branch stays today-only. Today's submit path is unchanged.
- **Abuse limits.** Each late answer and each day list / day view read loads the whole window, so
  they are capped per student, per API instance (in memory, like ADR-0003's practice cap): 300
  past-set answers an hour (every attempt counts; checked before the window is loaded, after the set, question
  and stored-answer lookups; today's path is never
  limited by it) and 600 day list / day view reads an hour; then 429 `too_many_attempts` with
  `Retry-After`.
- **No practising what is pending.** `POST /api/practice/attempts` refuses a question pending on any
  day in the window: 409 `answer_pending_first`.
- **Late is derived from dates:** answered day (school timezone) > `set_date`, one SQL helper in
  `api/src/lib/dates.ts`. No schema change.
- **Streak:** a late answer is activity **today** (`touchStreak(today)`); it never back-fills
  (decided 2026-12-06; the rejected alternative was "late answers never touch the streak").
- **Reports:** participation and the teacher calendar count late answers toward their day and
  flag them (`done[].late`, `late_answers`). Performance stays grouped by answered day.
- **Contracts promise counts and an expiry, not identities.** `pending` means "unanswered and
  answerable until `pending_until`". Clients refresh a day on 409 `not_pending` / `day_expired`.
  Installed feed builds show `error.message` and have no day view, so both messages tell the
  student to refresh for today's questions.

## Consequences

- No migration; rollback is an API revert. Late rows stay valid submissions.
- `PracticeDayDto.missed` now means "missed and expired or not answerable";
  `answered + pending + missed = total`. Changing `PENDING_DAYS` is a breaking contract change for
  installed builds.
- **Exit path to feed history (V2 item 4):** when per-student sets are frozen, the in-window branch
  of the classifier reads the frozen set when present and falls back to derivation otherwise; after
  `PENDING_DAYS` the fallback is deleted. No contract change and nothing to backfill, because pending
  never outlives the window.
- ADR-0003's "late answers are practice only" now applies only outside the window; its practice
  table, endpoints, rate limit and today exclusion stand.
- Release order: no over-the-air updates, so no student APK ships between PR #13 and the mobile half
  of this change; the API ships first in the same release window.

## Accepted risks

- A known set id can still be confirmed through two older paths: an unknown question id on an
  existing set answers "question not found", and today's set of another class answers 400 (both
  predate this ADR). Set ids are random v4 UUIDs and no student data is revealed.

- The pending list is a fair stand-in for, not a copy of, the cards the feed showed that day, and it
  can shift between fetches (a question seen elsewhere, a catalog or language change, a topic
  re-activated today drops out and returns tomorrow). Counts are honest; identities are not promised.
- A past day's participation can rise for up to 7 days after the fact. It is flagged late in the
  participation report (`done[].late`) and the teacher calendar's day (`late_answers`), but the
  calendar's month grid `participation_pct` rises with no flag; the flag is at day level only.
- A student can keep a streak alive on days with no activation by answering pending questions.
- Two concurrent late answers to one question on two sets can both pass the check (at most one
  extra counted answer); not worth a lock.
- Changing the school timezone re-labels which historical answers are late.
- After a rollback, late rows count toward their day's participation without the late flag.
- **Translated twins.** English and Kannada versions of a question are unlinked rows. While one is
  pending, a student whose preference is `both` can practise its twin from a missed list and see the
  key. Closing this needs a translation-group id on questions; out of scope.
- **Teacher day list is not org-scoped.** `GET /api/calendar/day/questions` is gated by the teacher
  role only, like the other teacher calendar routes; org scoping lands with the org milestone.
- **Two clocks at midnight.** The window and today's set are decided by the API clock
  (`todayInTz` at request time); late is decided by `answered_at` (database `now()`). A request
  across midnight can pass the window check on one day and be stamped the next: it is still
  recorded, and late is derived from the stamp.
- **A stale feed after midnight gets mixed results.** Cards of yesterday's feed answered after
  midnight take the past-set path: the ones pending on that day are accepted late, the others (a
  due review, a question already answered elsewhere) get 409 `not_pending`.
- **Replay after the day closes.** A replay returns the stored answer with `completed: true`
  (`completed` = nothing pending, and outside the window nothing is), even with `answered < total`.
- The abuse limits are per instance and reset on restart, as ADR-0003's.
