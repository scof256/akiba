BEGIN;
SET LOCAL search_path TO akiba, pg_catalog;
-- Support tables
CREATE TABLE IF NOT EXISTS ak_support_requests (
  id text PRIMARY KEY,
  owner text NOT NULL REFERENCES members(id),
  topic text NOT NULL,
  subject text NOT NULL,
  message text NOT NULL,
  created bigint NOT NULL,
  reply text,
  reviewer text REFERENCES members(id),
  answered bigint
);
CREATE INDEX IF NOT EXISTS ak_support_owner ON ak_support_requests(owner,created DESC);
CREATE INDEX IF NOT EXISTS ak_support_open ON ak_support_requests(created) WHERE answered IS NULL;
-- End support tables
ALTER TABLE ak_support_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE ak_support_requests FROM PUBLIC, anon, authenticated;
COMMIT;
