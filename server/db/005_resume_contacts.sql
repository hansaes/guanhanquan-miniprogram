CREATE TABLE resume_unlocks (
  id text PRIMARY KEY,
  openid text NOT NULL REFERENCES users(openid),
  resume_id text NOT NULL REFERENCES resumes(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz,
  attrs jsonb NOT NULL DEFAULT '{}',
  UNIQUE (openid, resume_id)
);
