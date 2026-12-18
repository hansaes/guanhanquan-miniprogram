ALTER TABLE uploads ALTER COLUMN openid DROP NOT NULL;
ALTER TABLE uploads ADD COLUMN admin_id text REFERENCES admins(id) ON DELETE RESTRICT;
ALTER TABLE uploads ADD CONSTRAINT uploads_one_owner CHECK (num_nonnulls(openid, admin_id) = 1);
CREATE INDEX uploads_admin_idx ON uploads (admin_id, created_at DESC) WHERE admin_id IS NOT NULL;
