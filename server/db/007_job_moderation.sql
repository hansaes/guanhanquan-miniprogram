-- 6: hidden for report review; 7: hidden pending employer deletion review.
ALTER TABLE jobs DROP CONSTRAINT jobs_status_check;
ALTER TABLE jobs ADD CONSTRAINT jobs_status_check CHECK (status IN (0,1,2,3,4,5,6,7));
ALTER TABLE jobs ADD COLUMN report_hidden_at timestamptz;
ALTER TABLE jobs ADD COLUMN deletion_requested_at timestamptz;
CREATE INDEX reports_recent_job_idx ON reports(job_id, created_at DESC, reporter_openid) WHERE status IN (0,1);
WITH duplicates AS (
  SELECT id, row_number() OVER (PARTITION BY job_id, reporter_openid ORDER BY created_at, id) AS n
  FROM reports WHERE job_id IS NOT NULL AND status IN (0,1)
)
UPDATE reports SET status = 3, handle_remark = '合并重复举报' WHERE id IN (SELECT id FROM duplicates WHERE n > 1);
CREATE UNIQUE INDEX reports_active_reporter_unique ON reports(job_id, reporter_openid) WHERE job_id IS NOT NULL AND status IN (0,1);

-- A deleted post must not erase application, report or moderation history.
-- Only the original identifier is retained; post content and contact details are removed.
ALTER TABLE applications ADD COLUMN original_job_id text;
ALTER TABLE reports ADD COLUMN original_job_id text;
ALTER TABLE reviews ADD COLUMN original_job_id text;
ALTER TABLE job_reviews ADD COLUMN original_job_id text;
ALTER TABLE applications ALTER COLUMN job_id DROP NOT NULL;
ALTER TABLE job_reviews ALTER COLUMN job_id DROP NOT NULL;
ALTER TABLE applications DROP CONSTRAINT applications_job_id_fkey;
ALTER TABLE reports DROP CONSTRAINT reports_job_id_fkey;
ALTER TABLE reviews DROP CONSTRAINT reviews_job_id_fkey;
ALTER TABLE job_reviews DROP CONSTRAINT job_reviews_job_id_fkey;
ALTER TABLE unlocks DROP CONSTRAINT unlocks_job_id_fkey;
ALTER TABLE favorites DROP CONSTRAINT favorites_job_id_fkey;
ALTER TABLE applications ADD FOREIGN KEY (job_id) REFERENCES jobs(id) ON DELETE SET NULL;
ALTER TABLE reports ADD FOREIGN KEY (job_id) REFERENCES jobs(id) ON DELETE SET NULL;
ALTER TABLE reviews ADD FOREIGN KEY (job_id) REFERENCES jobs(id) ON DELETE SET NULL;
ALTER TABLE job_reviews ADD FOREIGN KEY (job_id) REFERENCES jobs(id) ON DELETE SET NULL;
ALTER TABLE unlocks ADD FOREIGN KEY (job_id) REFERENCES jobs(id) ON DELETE CASCADE;
ALTER TABLE favorites ADD FOREIGN KEY (job_id) REFERENCES jobs(id) ON DELETE CASCADE;
CREATE FUNCTION preserve_deleted_job_references() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE applications SET original_job_id = OLD.id, status = CASE WHEN status = 'pending' THEN 'cancelled' ELSE status END WHERE job_id = OLD.id;
  UPDATE reports SET original_job_id = OLD.id WHERE job_id = OLD.id;
  UPDATE reviews SET original_job_id = OLD.id WHERE job_id = OLD.id;
  UPDATE job_reviews SET original_job_id = OLD.id WHERE job_id = OLD.id;
  RETURN OLD;
END;
$$;
CREATE TRIGGER preserve_deleted_job BEFORE DELETE ON jobs FOR EACH ROW EXECUTE FUNCTION preserve_deleted_job_references();

-- Apply the requested launch defaults once. Later admin edits are preserved.
INSERT INTO configs(id, key, value) VALUES
  ('setting-sign-in-v2', 'signInPoints', '10'),
  ('setting-report-window', 'reportWindowMinutes', '60'),
  ('setting-report-threshold', 'reportThreshold', '3')
ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now();
