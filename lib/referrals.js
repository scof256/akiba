import { query } from "./db";
import { databaseUrl } from "./database-config.mjs";
import { requireValue as check } from "./ak-config";

// Existing links and settlement work even while the visits migration is pending.
let installed = false;
export async function visitsReady() {
  if (!databaseUrl() || installed) return true;
  const [row] = await query(
    "SELECT to_regclass('akiba.ak_referral_visits') IS NOT NULL AS ready",
  );
  installed = !!row.ready;
  return installed;
}
const enabled =
  "NOT EXISTS (SELECT 1 FROM ak_runtime WHERE name='referral-off:' || p.id)";
export async function setReferrals(user, { product, active }) {
  check(user, "Sign in first.", 401);
  check(
    typeof product === "string" && typeof active === "boolean",
    "Choose a product and referral setting.",
  );
  const [row] = await query(
    "SELECT p.id FROM products p JOIN ak_listings a ON p.id=a.product WHERE p.id=$1 AND p.owner=$2 AND a.preview<>'' AND NOT EXISTS(SELECT 1 FROM ak_runtime WHERE name='deleted:products:'||p.id)",
    product,
    user.id,
  );
  check(row, "Listing unavailable.", 403);
  await writeReferrals(query, product, active);
  return { active };
}

export async function writeReferrals(run, product, active) {
  const key = "referral-off:" + product;
  if (active) await run("DELETE FROM ak_runtime WHERE name=$1", key);
  else
    await run(
      "INSERT INTO ak_runtime(name,setting) VALUES($1,'1') ON CONFLICT DO NOTHING",
      key,
    );
}

export async function referralLanding({ browser, user, product, ref, record }) {
  const [off] = await query(
    "SELECT 1 FROM ak_runtime WHERE name=$1",
    "referral-off:" + product,
  );
  if (off) return { enabled: false, handle: "" };
  const handle = ref.toLowerCase();
  if (!(await visitsReady())) return { enabled: true, handle };
  if (handle && record && /^[a-z][a-z0-9_]{2,23}$/.test(handle)) {
    await query(
      `INSERT INTO ak_referral_visits(product,affiliate,browser,visited)
      SELECT p.id,w.member,$1,$2 FROM products p
      JOIN ak_wallets w ON w.handle=$3 AND w.suspended=0
      JOIN ak_wallets seller ON seller.member=p.owner AND seller.suspended=0
      WHERE p.id=$4 AND p.published=1 AND w.member<>p.owner AND w.member<>$5 AND p.owner<>$5
      ON CONFLICT(product,affiliate,browser) DO UPDATE SET visited=excluded.visited`,
      browser,
      Date.now(),
      handle,
      product,
      user?.id || "",
    );
  }
  if (handle) return { enabled: true, handle };
  const [last] = await query(
    `SELECT w.handle FROM ak_referral_visits v JOIN ak_wallets w ON w.member=v.affiliate
    WHERE v.product=$1 AND v.browser=$2 AND v.visited>$3 AND w.suspended=0 ORDER BY v.visited DESC LIMIT 1`,
    product,
    browser,
    Date.now() - 30 * 86400000,
  );
  return { enabled: true, handle: last?.handle || "" };
}

export async function affiliateCatalog(user, search, page) {
  const limit = 24;
  const rows = await query(
    `SELECT p.id,p.title,p.price,a.slug,a.language,w.handle,w.display_name,c.name AS category,
    (SELECT max(amount) FROM ak_tiers WHERE product=p.id) AS highest
    FROM products p JOIN ak_listings a ON a.product=p.id
    JOIN ak_wallets w ON p.owner=w.member JOIN details d ON d.product=p.id
    JOIN active_categories c ON c.path=d.category
    WHERE p.published=1 AND w.suspended=0 AND p.owner<>$1 AND a.preview<>'' AND NOT EXISTS(SELECT 1 FROM ak_runtime WHERE name='deleted:products:'||p.id) AND p.price>0 AND ${enabled}
    AND (lower(p.title) LIKE $2 OR lower(w.display_name) LIKE $2 OR lower(c.name) LIKE $2 OR lower(a.language) LIKE $2)
    ORDER BY p.created DESC,p.id LIMIT 25 OFFSET $3`,
    user?.id || "",
    "%" + search.toLowerCase() + "%",
    page * limit,
  );
  return { rows: rows.slice(0, limit), more: rows.length > limit };
}

// Each transfer is one leg of a confirmed payment. A deposit and its balance
// contribute to earnings separately but count as one product sale.
export async function performance(user, seller) {
  const member = user.id;
  const tracked = await visitsReady();
  const rows = await query(
    `SELECT p.id,p.title,o.stage,o.paid,o.amount AS gross,
    t.amount AS earnings,t.status,w.handle AS promoter,
    CASE WHEN l.revoked=1 OR t.status='cancelled' OR d.status='upheld' THEN 'revoked'
      WHEN d.status='open' THEN 'disputed' ELSE 'confirmed' END AS state
    FROM ak_transfers t JOIN ak_orders o ON o.id=t.order_id
    JOIN products p ON p.id=o.product JOIN ak_licenses l ON l.order_id=o.id
    LEFT JOIN ak_disputes d ON d.order_id=coalesce(o.parent,o.id)
    LEFT JOIN ak_wallets w ON w.member=o.affiliate
    WHERE t.member=$1 AND t.role=$2 AND o.status='paid' AND o.stage IN ('full','deposit','balance')
    ORDER BY o.paid DESC,o.id`,
    member,
    seller ? "creator" : "affiliate",
  );
  const visits = tracked
    ? await query(
        `SELECT p.id,p.title,count(*) AS n FROM ak_referral_visits v JOIN products p ON p.id=v.product
    WHERE ${seller ? "p.owner" : "v.affiliate"}=$1 GROUP BY p.id,p.title`,
        member,
      )
    : [];
  const products = seller
    ? await query(
        `SELECT p.id,p.title,p.published,CASE WHEN ${enabled} THEN 1 ELSE 0 END AS active
    FROM products p JOIN ak_listings a ON a.product=p.id WHERE p.owner=$1 AND a.preview<>'' AND NOT EXISTS(SELECT 1 FROM ak_runtime WHERE name='deleted:products:'||p.id) ORDER BY p.created DESC`,
        member,
      )
    : [];
  const items = new Map();
  const metrics = () => ({
    visits: 0,
    sales: 0,
    referred: 0,
    gross: 0,
    earnings: 0,
    paid: 0,
    pending: 0,
    held: 0,
    blocked: 0,
    failed: 0,
  });
  const total = metrics();
  function item(row) {
    if (!items.has(row.id))
      items.set(row.id, { id: row.id, title: row.title, ...metrics() });
    return items.get(row.id);
  }
  for (const p of products) Object.assign(item(p), p);
  for (const v of visits) {
    item(v).visits = Number(v.n);
    total.visits += Number(v.n);
  }
  for (const r of rows) {
    for (const m of [total, item(r)]) {
      if (r.status === "paid") m.paid += r.earnings;
      if (r.state !== "confirmed") {
        if (r.status !== "paid") m.blocked += r.earnings;
        continue;
      }
      if (r.stage !== "balance") {
        m.sales++;
        if (r.promoter) m.referred++;
      }
      m.gross += r.gross;
      m.earnings += r.earnings;
      if (r.status === "held") m.held += r.earnings;
      if (r.status === "failed") m.failed += r.earnings;
      if (["queued", "processing"].includes(r.status)) m.pending += r.earnings;
    }
  }
  return {
    tracked,
    total,
    products: Array.from(items.values()),
    recent: rows.slice(0, 20),
  };
}
