# 0002 — STEMRI default question bank and the per-topic switch

Status: **Accepted** · Date: 2026-12-05 · Supersedes: nothing · Superseded by: nothing

## Context

Teachers asked to "select or deselect" the STEMRI default questions (the question bank loaded from
`content/*.json` by the seed script) so that a topic can be revised with only their own questions.
There is no column that marks a question as STEMRI content, and there are no organisations yet
(feature plan PR-01): the catalog is one school-wide set of chapters and sections.

## Decision

- **A STEMRI question is one with `created_by IS NULL`.** Seed rows have no author; teacher-created and
  CSV-imported rows carry the teacher's id from the verified token. A teacher editing a STEMRI question
  does not change `created_by`, so it stays STEMRI.
- The predicate is written in exactly one place, `isDefaultBank()` in `api/src/lib/reviews.ts`. Every
  query that serves or counts questions (`servableBaseWhere`, `servableWhere`, `servableJoin`, syllabus)
  goes through it.
- **The switch is per section** (`sections.include_default boolean not null default true`). Off means
  STEMRI questions in that topic are neither served nor counted (feed, daily targets, activation counts,
  reports, `/me`). Teacher-written questions are unaffected. Any teacher may flip it, like every other
  catalog edit today.
- Default **on**, so deploying changes nothing until a teacher turns a topic off.

## Consequences

- Before shipping, production data must be checked: if staff loaded default content through the in-app
  CSV import, those rows carry a teacher id and ignore the switch (see `docs/DEPLOY.md`).
- Moving to an explicit marker later (STEMRI content imported by staff, AI-generated cards in PR-14, a
  shared cross-org bank) is a one-helper change in `isDefaultBank()` plus a backfill.
- Turning the switch off also recomputes **historical** targets: past participation reports and
  past-day `missed` counts (practice, ADR-0003) shift. Archiving a question already has the same
  effect; the real fix is recording which questions were served (V2 backlog).
- The switch is school-wide per section. If PR-01 makes the catalog a shared cross-org bank rather than
  per-org rows, the flag moves to `org_section_settings(org_id, section_id, include_default)`, seeded
  from this column. Nothing is foreclosed.
- STEMRI flashcards already in a student's spaced-repetition queue pause while their topic is off and
  come back when it is turned on.
