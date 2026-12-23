-- Existing Day 2 history has no pending provider work. New inserts enqueue atomically.
ALTER TABLE balls ADD COLUMN IF NOT EXISTS commentary_pending boolean NOT NULL DEFAULT false;
ALTER TABLE balls ALTER COLUMN commentary_pending SET DEFAULT true;
CREATE INDEX IF NOT EXISTS commentary_queue ON balls(match_id,seq) WHERE commentary_pending;
CREATE INDEX IF NOT EXISTS balls_innings ON balls(match_id, ((payload->>'innings')::int),seq);
