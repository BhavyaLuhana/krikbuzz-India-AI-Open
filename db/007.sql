-- A browser subscription belongs to one device. Slots cap active devices per fan.
CREATE TABLE IF NOT EXISTS wicket_subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  slot INTEGER NOT NULL CHECK (slot BETWEEN 1 AND 5),
  endpoint TEXT NOT NULL UNIQUE CHECK (length(endpoint) BETWEEN 1 AND 2048),
  p256dh TEXT NOT NULL,
  auth_secret TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  last_seq INTEGER NOT NULL,
  UNIQUE(user_id, slot)
);
CREATE INDEX IF NOT EXISTS wicket_expiry ON wicket_subscriptions(expires_at);
