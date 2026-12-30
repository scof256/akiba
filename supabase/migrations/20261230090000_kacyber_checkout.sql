BEGIN;
SET LOCAL search_path TO akiba, pg_catalog;
-- Hosted checkout
CREATE TABLE IF NOT EXISTS ak_kacyber_sessions (
  order_id text PRIMARY KEY REFERENCES ak_orders(id),
  session_id text NOT NULL UNIQUE,
  checkout_url text NOT NULL,
  created bigint NOT NULL
);
-- End hosted checkout
ALTER TABLE ak_kacyber_sessions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE ak_kacyber_sessions FROM PUBLIC, anon, authenticated;
COMMIT;
