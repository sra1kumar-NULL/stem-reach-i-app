-- Feedback round (Dec 2026), part B: optional question hints.
-- Idempotent. Apply manually in the Supabase SQL editor BEFORE deploying the API
-- (the API's startup schema check refuses to boot without this column).

ALTER TABLE questions ADD COLUMN IF NOT EXISTS hint text NULL;

-- Verification: must return one row.
SELECT column_name FROM information_schema.columns
WHERE table_schema = 'public' AND table_name = 'questions' AND column_name = 'hint';
