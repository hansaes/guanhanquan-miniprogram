CREATE TABLE application_unlocks (
  id text PRIMARY KEY,
  openid text NOT NULL REFERENCES users(openid),
  application_id text NOT NULL REFERENCES applications(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz,
  attrs jsonb NOT NULL DEFAULT '{}',
  UNIQUE (openid, application_id)
);
