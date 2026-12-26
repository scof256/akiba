import {
  databaseConfigured,
  databaseUrl,
  postgresOptions,
} from "./database-config.mjs";
import { Pool } from "pg";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { authenticateSession } from "./workos";

let local, pool;

function postgres() {
  if (!pool) {
    pool = new Pool({
      ...postgresOptions(),
      max: 3,
      idleTimeoutMillis: 5000,
    });
    pool.on("error", () => console.error("Idle database connection closed"));
  }
  return pool;
}

// Keep a settlement's conditional order update, postings and licenses on one connection.
let queue = Promise.resolve();
async function serialized(work) {
  const prior = queue;
  let unlock;
  queue = new Promise((resolve) => {
    unlock = resolve;
  });
  await prior;
  try {
    return await work();
  } finally {
    unlock();
  }
}
export async function transaction(work) {
  if (databaseUrl()) {
    const client = await postgres().connect();
    try {
      await client.query("BEGIN; SET LOCAL search_path TO akiba, pg_catalog");
      const result = await work(
        async (sql, ...args) => (await client.query(sql, args)).rows,
      );
      await client.query("COMMIT");
      return result;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }
  await initialize();
  return serialized(async () => {
    local.exec("BEGIN IMMEDIATE");
    try {
      const result = await work(sqlite);
      local.exec("COMMIT");
      return result;
    } catch (error) {
      local.exec("ROLLBACK");
      throw error;
    }
  });
}
export async function query(sql, ...args) {
  if (databaseUrl()) return transaction((run) => run(sql, ...args));
  await initialize();
  return serialized(() => sqlite(sql, ...args));
}
function sqlite(sql, ...args) {
  const values = [];
  const stmt = local.prepare(
    sql.replace(/\$(\d+)/g, (_, i) => {
      values.push(args[i - 1]);
      return "?";
    }),
  );
  return stmt.all(...values);
}

export const digest = (s) => createHash("sha256").update(s).digest("hex");

export async function initialize() {
  if (databaseUrl() || local) return;
  if (process.env.VERCEL)
    throw Error("Configure SUPABASE_DB_URL, DATABASE_URL or POSTGRES_URL");
  const { DatabaseSync } = await import("node:sqlite");
  if (local) return;
  const db = new DatabaseSync(process.env.SQLITE_FILE || "akiba.sqlite");
  const migration = readFileSync(
    join(process.cwd(), "supabase/migrations/20260601000000_akiba.sql"),
    "utf8",
  );
  try {
    db.exec("BEGIN IMMEDIATE");
    db.exec(
      migration.split("-- Shared tables")[1].split("-- Shared indexes")[0],
    );
    if (
      !db
        .prepare("PRAGMA table_info(members)")
        .all()
        .some((c) => c.name === "workos_id")
    )
      db.exec("ALTER TABLE members ADD COLUMN workos_id text");
    db.exec(migration.split("-- Shared indexes")[1].split("COMMIT;")[0]);
    db.exec(
      "INSERT INTO receipts SELECT 'legacy-' || member || '-' || product,member,product,1,'',amount,0,0,created,'paid','','','',0,'' FROM orders WHERE true ON CONFLICT DO NOTHING",
    );
    db.exec(
      readFileSync(
        join(process.cwd(), "supabase/migrations/20260602000000_vault.sql"),
        "utf8",
      )
        .split("-- Vault tables")[1]
        .split("-- Vault end")[0],
    );
    const events = readFileSync(
      join(process.cwd(), "supabase/migrations/20260603000000_events.sql"),
      "utf8",
    );
    db.exec(events.split("-- Event tables")[1].split("-- End event tables")[0]);
    if (
      !db
        .prepare(
          "SELECT 1 FROM sqlite_master WHERE type='table' AND name='categories'",
        )
        .get()
    ) {
      const categories = readFileSync(
        join(
          process.cwd(),
          "supabase/migrations/20261223113827_categories.sql",
        ),
        "utf8",
      );
      db.exec(
        categories.split("-- Category schema")[1].split("-- Category end")[0],
      );
      db.exec(
        "ALTER TABLE details ADD COLUMN category_ref TEXT GENERATED ALWAYS AS (nullif(category,'')) VIRTUAL REFERENCES categories(path) ON DELETE RESTRICT",
      );
    }
    if (
      !db
        .prepare("PRAGMA table_info(ak_listings)")
        .all()
        .some((c) => c.name === "store_key")
    ) {
      const rules = readFileSync(
        join(
          process.cwd(),
          "supabase/migrations/20261223114444_listing_store.sql",
        ),
        "utf8",
      );
      db.exec(
        rules.split("-- Listing store")[1].split("-- End listing store")[0],
      );
    }
    const referrals = readFileSync(
      join(process.cwd(), "supabase/migrations/20261224185000_referrals.sql"),
      "utf8",
    );
    db.exec(
      referrals
        .split("-- Referral tables")[1]
        .split("-- End referral tables")[0],
    );
    const promotions = readFileSync(
      join(
        process.cwd(),
        "supabase/migrations/20261224182000_vendor_promotions.sql",
      ),
      "utf8",
    );
    db.exec(
      promotions
        .split("-- Promotion tables")[1]
        .split("-- End promotion tables")[0],
    );
    const support = readFileSync(
      join(
        process.cwd(),
        "supabase/migrations/20261226103547_vendor_support.sql",
      ),
      "utf8",
    );
    db.exec(
      support.split("-- Support tables")[1].split("-- End support tables")[0],
    );
    db.exec("COMMIT");
    local = db;
  } catch (error) {
    db.close();
    throw error;
  }
}

export async function member(req) {
  if (!req.cookies.session || !databaseConfigured()) return null;
  const token = digest(req.cookies.session);
  const [row] = await query(
    "SELECT id,email,workos_id,sealed,session_id FROM members JOIN auth_sessions ON member=id WHERE token=$1 AND expires>$2",
    token,
    Date.now(),
  );
  if (!row) return null;
  const auth = await authenticateSession(row.sealed);
  if (
    !auth?.authenticated ||
    !auth.user.emailVerified ||
    auth.user.id !== row.workos_id ||
    auth.sessionId !== row.session_id ||
    auth.user.email.toLowerCase() !== row.email
  )
    return null;
  if (auth.sealedSession)
    await query(
      "UPDATE auth_sessions SET sealed=$1 WHERE token=$2 AND sealed=$3",
      auth.sealedSession,
      token,
      row.sealed,
    );
  return { id: row.id, email: row.email };
}

// Guest access is tied to this browser, never to an unverified email address.
export async function guest(req) {
  if (!req.cookies.guest || !databaseConfigured()) return null;
  const [visitor] = await query(
    "SELECT id,email FROM guests WHERE token=$1 AND expires>$2",
    digest(req.cookies.guest),
    Date.now(),
  );
  return visitor ? { ...visitor, guest: true } : null;
}
