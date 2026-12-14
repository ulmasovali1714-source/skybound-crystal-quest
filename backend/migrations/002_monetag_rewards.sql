CREATE TABLE skybound_monetag_sessions (
  ymid TEXT PRIMARY KEY,
  telegram_id BIGINT NOT NULL REFERENCES skybound_users(telegram_id),
  zone_id BIGINT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'valued', 'non_valued')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  processed_at TIMESTAMPTZ
);

CREATE INDEX skybound_monetag_sessions_user_time
  ON skybound_monetag_sessions(telegram_id, created_at DESC);

CREATE TABLE skybound_monetag_milestones (
  telegram_id BIGINT PRIMARY KEY REFERENCES skybound_users(telegram_id),
  progress INTEGER NOT NULL DEFAULT 0 CHECK (progress BETWEEN 0 AND 4),
  cooldown_until TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
