CREATE TABLE IF NOT EXISTS predictions (
    match_id TEXT NOT NULL REFERENCES matches(id),
    innings INTEGER NOT NULL CHECK (innings > 0),
    "over" INTEGER NOT NULL CHECK ("over" BETWEEN 0 AND 4),
    user_id UUID NOT NULL,
    bucket TEXT NOT NULL CHECK (bucket IN ('0-5', '6-10', '11+')),
    points INTEGER CHECK (points IN (0, 3, 10)),
    voided BOOLEAN NOT NULL DEFAULT false,
    CHECK (NOT voided OR points IS NULL),
    PRIMARY KEY (match_id, innings, "over", user_id)
);

CREATE INDEX IF NOT EXISTS predictions_user_idx
    ON predictions (match_id, user_id, innings, "over");
