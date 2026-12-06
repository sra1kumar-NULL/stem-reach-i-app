-- Feedback round (Dec 2026), part D: practice on past days (retakes + missed questions).
-- Idempotent. Apply manually in the Supabase SQL editor BEFORE deploying the API
-- (the API's startup schema check refuses to boot without this table).
-- Practice never touches submissions, streaks, review_states or reports (ADR-0003).

CREATE TABLE IF NOT EXISTS practice_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  -- RESTRICT (default): a question with practice history is archived, not deleted.
  question_id uuid NOT NULL REFERENCES questions(id),
  daily_set_id uuid NOT NULL REFERENCES daily_sets(id) ON DELETE CASCADE,
  selected_option smallint NULL,
  self_eval text NULL,
  is_correct boolean NOT NULL,
  attempted_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT practice_attempts_self_eval_check CHECK (self_eval IS NULL OR self_eval IN ('got_it', 'need_practice', 'again', 'hard', 'good', 'easy')),
  CONSTRAINT practice_attempts_one_answer_check CHECK ((selected_option IS NULL) <> (self_eval IS NULL))
);

CREATE INDEX IF NOT EXISTS idx_practice_attempts_student_set ON practice_attempts (student_id, daily_set_id);
CREATE INDEX IF NOT EXISTS idx_practice_attempts_question ON practice_attempts (question_id);

ALTER TABLE practice_attempts ENABLE ROW LEVEL SECURITY;
-- No policies: only the API (service connection) reads/writes, like the other tables.

-- Verification: must return one row.
SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'practice_attempts';
