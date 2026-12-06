-- Feedback round (Dec 2026), part C: per-topic "Include STEMRI questions" switch.
-- Idempotent. Apply manually in the Supabase SQL editor BEFORE deploying the API
-- (the API's startup schema check refuses to boot without this column).
-- Default true: nothing changes for students until a teacher turns a topic's switch off.

ALTER TABLE sections ADD COLUMN IF NOT EXISTS include_default boolean NOT NULL DEFAULT true;

-- Verification: must return one row.
SELECT column_name FROM information_schema.columns
WHERE table_schema = 'public' AND table_name = 'sections' AND column_name = 'include_default';

-- Rollback without a deploy (re-enables STEMRI questions everywhere):
--   UPDATE sections SET include_default = true;
