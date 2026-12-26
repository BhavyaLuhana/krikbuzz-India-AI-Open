CREATE TABLE IF NOT EXISTS chat_admissions (
    user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    attempts TIMESTAMPTZ[] NOT NULL CHECK (cardinality(attempts) BETWEEN 1 AND 5),
    expires_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS chat_admissions_expires_at_idx
    ON chat_admissions (expires_at);

CREATE OR REPLACE FUNCTION admit_chat_attempt(p_user_id UUID)
RETURNS BOOLEAN LANGUAGE plpgsql AS $$
DECLARE
    attempted_at TIMESTAMPTZ;
    recent_attempts TIMESTAMPTZ[];
BEGIN
    -- All admissions for this user serialize on the existing user row.
    PERFORM 1 FROM users WHERE id = p_user_id FOR NO KEY UPDATE;
    IF NOT FOUND THEN
        RETURN false;
    END IF;

    attempted_at := clock_timestamp();
    SELECT ARRAY(
        SELECT attempt FROM unnest(admissions.attempts) AS attempt
        WHERE attempt > attempted_at - INTERVAL '10 seconds'
        ORDER BY attempt
    ) INTO recent_attempts
    FROM chat_admissions admissions WHERE user_id = p_user_id;

    IF cardinality(recent_attempts) >= 5 THEN
        RETURN false;
    END IF;

    INSERT INTO chat_admissions (user_id, attempts, expires_at)
    VALUES (p_user_id, array_append(recent_attempts, attempted_at), attempted_at + INTERVAL '10 seconds')
    ON CONFLICT (user_id) DO UPDATE
    SET attempts = EXCLUDED.attempts, expires_at = EXCLUDED.expires_at;

    -- Reclaim idle users in small batches without waiting on other admissions.
    DELETE FROM chat_admissions WHERE user_id IN (
        SELECT user_id FROM chat_admissions
        WHERE expires_at <= attempted_at
        ORDER BY expires_at
        LIMIT 64
        FOR UPDATE SKIP LOCKED
    );

    RETURN true;
END;
$$;
