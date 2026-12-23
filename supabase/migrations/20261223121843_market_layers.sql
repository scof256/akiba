BEGIN;
SET LOCAL search_path TO akiba, pg_catalog;
-- Core tables
CREATE TABLE IF NOT EXISTS ak_sale_terms (
 order_id text PRIMARY KEY REFERENCES ak_orders(id), channel text NOT NULL CHECK(channel IN ('direct','marketplace','ticket')),
 promo text NOT NULL, rate integer NOT NULL CHECK(rate>0)
);
CREATE TABLE IF NOT EXISTS ak_pesapal (
 id text PRIMARY KEY, tracking text NOT NULL UNIQUE, mode text NOT NULL, currency text NOT NULL CHECK(currency IN ('UGX','USD')),
 amount integer NOT NULL CHECK(amount>0), redirect text NOT NULL, state text NOT NULL DEFAULT 'pending', created bigint NOT NULL
);
CREATE TABLE IF NOT EXISTS ak_replays (
 event_id text PRIMARY KEY REFERENCES ak_events(id), recording text NOT NULL, slides text NOT NULL
);
CREATE TABLE IF NOT EXISTS ak_courses (
 product text PRIMARY KEY REFERENCES products(id), content text NOT NULL
);
CREATE TABLE IF NOT EXISTS ak_certificates (
 code text PRIMARY KEY, buyer text NOT NULL, product text NOT NULL REFERENCES products(id), learner text NOT NULL, title text NOT NULL,
 score integer NOT NULL CHECK(score BETWEEN 70 AND 100), issued bigint NOT NULL, UNIQUE(buyer,product)
);
CREATE TABLE IF NOT EXISTS ak_trust (
 member text PRIMARY KEY REFERENCES members(id), kyc text NOT NULL DEFAULT 'pending' CHECK(kyc IN ('pending','verified','rejected')),
 evidence text NOT NULL, kacita integer NOT NULL DEFAULT 0, reviewer text REFERENCES members(id), updated bigint NOT NULL
);
CREATE TABLE IF NOT EXISTS ak_withdrawals (
 id text PRIMARY KEY, member text NOT NULL REFERENCES ak_trust(member), mode text NOT NULL,
 cents integer NOT NULL CHECK((method='momo' AND cents>=1000) OR (method='bank' AND cents>=5000)),
 method text NOT NULL, destination text NOT NULL, state text NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','approved','paid','rejected')),
 reviewer text REFERENCES members(id), reference text UNIQUE, created bigint NOT NULL, updated bigint NOT NULL
);
CREATE INDEX IF NOT EXISTS ak_withdrawals_member ON ak_withdrawals(member,mode,state);
CREATE TABLE IF NOT EXISTS ak_builder_limits (member text PRIMARY KEY REFERENCES members(id), started bigint NOT NULL);
-- End core
ALTER TABLE ak_sale_terms ENABLE ROW LEVEL SECURITY;
ALTER TABLE ak_pesapal ENABLE ROW LEVEL SECURITY;
ALTER TABLE ak_replays ENABLE ROW LEVEL SECURITY;
ALTER TABLE ak_courses ENABLE ROW LEVEL SECURITY;
ALTER TABLE ak_certificates ENABLE ROW LEVEL SECURITY;
ALTER TABLE ak_trust ENABLE ROW LEVEL SECURITY;
ALTER TABLE ak_withdrawals ENABLE ROW LEVEL SECURITY;
ALTER TABLE ak_builder_limits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ak_sale_terms, ak_pesapal, ak_replays, ak_courses, ak_certificates, ak_trust, ak_withdrawals, ak_builder_limits FROM PUBLIC, anon, authenticated;
COMMIT;
