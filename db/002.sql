CREATE TABLE IF NOT EXISTS matches (
    id TEXT PRIMARY KEY,
    seq INTEGER NOT NULL DEFAULT 0 CHECK (seq >= 0),
    next_due_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    score JSONB NOT NULL,
    striker INTEGER NOT NULL DEFAULT 0,
    non_striker INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS balls (
    match_id TEXT NOT NULL REFERENCES matches(id),
    seq INTEGER NOT NULL CHECK (seq > 0),
    payload JSONB NOT NULL,
    PRIMARY KEY (match_id, seq)
);

INSERT INTO matches (id, score)
VALUES ('demo', '{
    "innings": 1,
    "runs": 0,
    "wickets": 0,
    "legalBalls": 0,
    "overs": "0.0",
    "runRate": 0,
    "battingTeam": "Mumbai Waves",
    "bowlingTeam": "Delhi Falcons",
    "target": null
}'::jsonb)
ON CONFLICT (id) DO NOTHING;
