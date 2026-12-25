CREATE TABLE IF NOT EXISTS innings_summaries (
    match_id TEXT NOT NULL REFERENCES matches(id),
    innings INTEGER NOT NULL CHECK (innings > 0),
    seq INTEGER NOT NULL CHECK (seq > 0),
    payload JSONB NOT NULL,
    PRIMARY KEY (match_id, innings)
);
