import { effectiveAccess } from "./superadmin";
import { changeListing } from "./product-management";
import { lockVendor } from "./vendors";
import { randomUUID } from "node:crypto";
import { query, transaction, member } from "./db";
import { can, rolesFrom } from "./permissions";
import { paymentMode, requireValue as check } from "./ak-config";
import { visibleSections, adminUrl, statusFilters } from "./admin-pages";

const size = 20;
const missing = { notFound: true };
const identity = `SELECT m.id,m.email,coalesce(nullif(c.full_name,''),nullif(p.name,''),w.display_name) AS name,w.handle,
 CASE WHEN EXISTS(SELECT 1 FROM ak_runtime WHERE name='hold:vendors:'||m.id) THEN 'suspended' ELSE (SELECT state FROM ak_vendor_applications WHERE member=m.id ORDER BY submitted DESC LIMIT 1) END AS vendor,
 nullif(c.accepted,0) AS created,a.superadmin,a.admin,a.vendors,a.support,a.payments,a.catalog
 FROM members m LEFT JOIN profiles p ON p.owner=m.id LEFT JOIN ak_customers c ON c.member=m.id LEFT JOIN ak_wallets w ON w.member=m.id
 LEFT JOIN ak_staff_access a ON a.member=m.id AND a.identity_id=m.workos_id WHERE m.workos_id IS NOT NULL`;
const products = `SELECT p.id,p.title,p.owner,m.email AS seller,p.created,p.price,
 CASE WHEN l.product IS NULL THEN 'USD' ELSE 'UGX' END AS currency,
 CASE WHEN trash.name IS NOT NULL THEN 'deleted' WHEN h.name IS NOT NULL THEN 'blocked' WHEN p.published=1 THEN 'published' ELSE 'unpublished' END AS status
 FROM products p JOIN members m ON m.id=p.owner LEFT JOIN ak_listings l ON l.product=p.id
 LEFT JOIN ak_runtime trash ON trash.name='deleted:products:'||p.id
 LEFT JOIN ak_runtime h ON h.name='hold:products:'||p.id`;
const events = `SELECT e.id,e.title,e.owner,m.email AS seller,e.created,e.starts,e.venue,e.capacity,
 CASE WHEN h.name IS NOT NULL THEN 'blocked' ELSE e.state END AS status,
 (SELECT coalesce(sum(qty),0) FROM ak_bookings WHERE event_id=e.id AND state='confirmed') AS booked
 FROM ak_events e JOIN members m ON m.id=e.owner LEFT JOIN ak_runtime h ON h.name='hold:events:'||e.id`;
// A ticket and its Mobile Money order share an ID. Count the charge once.
// Keep provider environments separate. Never return card, wallet or delivery secrets.
const purchases = `SELECT r.id,r.created,r.product,p.title,'products' AS kind,p.owner,s.email AS seller,
 r.buyer,b.id AS customer_member,coalesce(b.email,g.email,'Guest') AS customer,r.amount,'USD' AS currency,
 r.state AS status,r.variant AS detail,r.qty,r.fee,r.tax
 FROM receipts r JOIN products p ON p.id=r.product JOIN members s ON s.id=p.owner
 LEFT JOIN members b ON b.id=r.buyer LEFT JOIN guests g ON g.id=r.buyer
 UNION ALL SELECT o.id,o.created,o.product,coalesce(e.title,p.title,'Unknown listing'),
 CASE WHEN o.stage='event' THEN 'events' ELSE 'products' END,o.owner,s.email,
 o.buyer,b.id,coalesce(b.email,nullif(o.buyer_name,''),'Guest'),o.amount,'UGX',
 CASE WHEN t.state IN ('refunded','refunding','review','cancelled') THEN t.state ELSE coalesce((SELECT setting FROM ak_runtime WHERE name='sandbox-result:'||o.id),o.status) END,
 o.stage||' · '||o.tier,coalesce(t.qty,1),NULL,NULL
 FROM ak_orders o JOIN members s ON s.id=o.owner LEFT JOIN members b ON b.id=o.buyer
 LEFT JOIN products p ON p.id=o.product LEFT JOIN ak_events e ON e.id=o.product
 LEFT JOIN ak_bookings t ON t.id=o.id AND o.stage='event'
 WHERE o.mode=$1 AND o.stage<>'promotion'`;
const payouts = `SELECT t.id,t.order_id,t.role,t.member AS owner,m.email AS seller,t.amount,t.due,t.status,t.updated AS created,
 coalesce(e.title,p.title,'Unknown listing') AS title,t.network
 FROM ak_transfers t JOIN ak_orders o ON o.id=t.order_id JOIN members m ON m.id=t.member
 LEFT JOIN products p ON p.id=o.product LEFT JOIN ak_events e ON e.id=o.product WHERE o.mode=$1`;
const activity = `SELECT r.id,r.action,r.subject,r.reason,r.created,m.email AS actor FROM ak_reviews r LEFT JOIN members m ON m.id=r.reviewer
 UNION ALL SELECT l.id,'staff roles',l.target,l.reason,l.created,m.email FROM ak_staff_log l LEFT JOIN members m ON m.id=l.actor`;
const sources = {
  products,
  events,
  purchases,
  payouts,
  activity,
  users: `SELECT *,coalesce(vendor,'unverified') AS status FROM (${identity}) u`,
};
const searchFields = {
  users: ["id", "email", "name", "handle"],
  products: ["id", "title", "seller"],
  events: ["id", "title", "seller", "venue"],
  purchases: ["id", "seller", "customer", "title", "product"],
  payouts: ["id", "order_id", "seller", "title"],
  activity: ["subject", "actor", "reason", "action"],
};

async function list(section, { q, status, page, owner, buyer, product }, mode) {
  const args = ["purchases", "payouts"].includes(section) ? [mode] : [];
  const where = [];
  function bind(v) {
    args.push(v);
    return "$" + args.length;
  }
  if (q) {
    const like = bind(
      "%" + q.toLowerCase().replace(/[!%_]/g, (c) => "!" + c) + "%",
    );
    where.push(
      "(" +
        searchFields[section]
          .map((f) => "lower(" + f + ") LIKE " + like + " ESCAPE '!'")
          .join(" OR ") +
        ")",
    );
  }
  if (status) where.push("status=" + bind(status));
  else if (section === "products") where.push("status<>'deleted'");
  if (buyer) where.push("buyer=" + bind(buyer));
  if (owner) where.push("owner=" + bind(owner));
  if (product) where.push("product=" + bind(product));
  const rows = await query(
    `SELECT * FROM (${sources[section]}) records ${where.length ? "WHERE " + where.join(" AND ") : ""}
 ORDER BY coalesce(created,0) DESC,id LIMIT ${size + 1} OFFSET ${size * page}`,
    ...args,
  );
  const items = rows.slice(0, size);
  return {
    rows: section === "users" ? items.map(effectiveAccess) : items,
    more: rows.length > size,
  };
}

async function profile(id) {
  const [user] = await query(identity + " AND m.id=$1", id);
  if (!user) return null;
  const [stats] = await query(
    `SELECT (SELECT count(*) FROM products WHERE owner=$1 AND NOT EXISTS(SELECT 1 FROM ak_runtime WHERE name='deleted:products:'||products.id)) AS products,
 (SELECT count(*) FROM ak_events WHERE owner=$1) AS events,
 (SELECT count(*) FROM auth_sessions WHERE member=$1 AND expires>$2) AS sessions,
 (SELECT count(*) FROM ak_support_requests WHERE owner=$1 AND answered IS NULL) AS tickets`,
    id,
    Date.now(),
  );
  const access = effectiveAccess(user);
  return { ...access, staff: rolesFrom(access), stats };
}

async function record(section, id, mode) {
  if (section === "users") return profile(id);
  const finance = ["purchases", "payouts"].includes(section);
  const [row] = await query(
    "SELECT * FROM (" +
      sources[section] +
      ") records WHERE id=" +
      (finance ? "$2" : "$1"),
    ...(finance ? [mode, id] : [id]),
  );
  if (!row) return null;
  if (["products", "events"].includes(section)) {
    const event = section === "events";
    const [details] = await query(
      event
        ? "SELECT description,organizer,ends FROM ak_events WHERE id=$1"
        : "SELECT p.description,d.kind,d.category FROM products p LEFT JOIN details d ON d.product=p.id WHERE p.id=$1",
      id,
    );
    const reports = await query(
      "SELECT r.ticket,s.message,s.created,s.answered,r.publisher FROM ak_reports r JOIN ak_support_requests s ON s.id=r.ticket WHERE r.listing=$1 AND r.kind=$2 ORDER BY s.created DESC LIMIT 20",
      id,
      event ? "event" : "product",
    );
    const log = await query(
      "SELECT r.action,r.reason,r.created,m.email FROM ak_reviews r JOIN members m ON m.id=r.reviewer WHERE r.subject=$1 ORDER BY r.created DESC LIMIT 20",
      section + ":" + id,
    );
    const changes = await query(
      event
        ? "SELECT actor,action,created FROM ak_event_log WHERE event_id=$1 AND action IN ('publish','published','pause','draft') ORDER BY created DESC LIMIT 10"
        : "SELECT actor,action,created FROM ak_listing_history WHERE product=$1 ORDER BY created DESC LIMIT 10",
      id,
    );
    return { ...row, ...details, reports, log, changes };
  }
  if (section === "purchases") {
    row.transfers = await query(
      "SELECT id,amount,status,role FROM (" + payouts + ") x WHERE order_id=$2",
      mode,
      id,
    );
    const [dispute] = await query(
      "SELECT reason,status FROM ak_disputes WHERE order_id=$1",
      id,
    );
    row.dispute = dispute || null;
  }
  return row;
}

const counts = {
  users: "SELECT count(*) AS total FROM members WHERE workos_id IS NOT NULL",
  vendors:
    "SELECT count(*) AS total FROM ak_vendor_applications WHERE state='pending'",
  products: "SELECT count(*) AS total FROM products WHERE published=1",
  events: "SELECT count(*) AS total FROM ak_events WHERE state='published'",
  support:
    "SELECT count(*) AS total FROM ak_support_requests WHERE answered IS NULL",
  review: "SELECT count(*) AS total FROM ak_disputes WHERE status='open'",
  categories: "SELECT count(*) AS total FROM active_categories",
};
async function overview(user, mode) {
  const finance = can(user, "payments");
  const keys = visibleSections(user)
    .map(([key]) => key)
    .filter((key) => counts[key] || key === "purchases");
  // Each role gets only its own counters in a single database round trip.
  const fields = keys.map((key) =>
    key === "purchases"
      ? "(SELECT count(*) FROM (" +
        purchases +
        ") sales WHERE status='paid' AND amount>0 AND created>=$2) AS purchases"
      : "(" + counts[key] + ") AS " + key,
  );
  const [row] = fields.length
    ? await query(
        "SELECT " + fields.join(", "),
        ...(finance ? [mode, Date.now() - 30 * 86400000] : []),
      )
    : [{}];
  const metrics = Object.fromEntries(
    keys.map((key) => [key, Number(row[key])]),
  );
  const recent = finance
    ? await query(
        "SELECT id,title,created,status,amount,currency FROM (" +
          purchases +
          ") sales ORDER BY created DESC,id LIMIT 5",
        mode,
      )
    : [];
  const changes = can(user, "admin")
    ? await query(
        "SELECT id,action,actor,created FROM (" +
          activity +
          ") actions ORDER BY created DESC,id LIMIT 5",
      )
    : [];
  const reports = can(user, "vendors")
    ? await query(
        `SELECT r.ticket,r.listing,r.title,r.kind,s.created FROM ak_reports r JOIN ak_support_requests s ON s.id=r.ticket WHERE s.answered IS NULL ORDER BY s.created DESC LIMIT 6`,
      )
    : [];
  const pending = can(user, "vendors")
    ? await query(
        "SELECT id,member,legal_name,submitted FROM ak_vendor_applications WHERE state='pending' ORDER BY submitted LIMIT 6",
      )
    : [];
  return { metrics, reports, pending, recent, changes };
}

async function sales(mode, days) {
  const cutoff = Date.now() - days * 86400000;
  const sql =
    " FROM (" +
    purchases +
    ") x WHERE status='paid' AND amount>0 AND created>=$2";
  const totals = await query(
    "SELECT currency,count(*) AS sales,sum(amount) AS gross" +
      sql +
      " GROUP BY currency ORDER BY currency",
    mode,
    cutoff,
  );
  const top = await query(
    "SELECT product,kind,title,seller,currency,count(*) AS sales,sum(amount) AS gross" +
      sql +
      " GROUP BY product,kind,title,seller,currency ORDER BY sales DESC,product LIMIT 20",
    mode,
    cutoff,
  );
  return { totals, top, days };
}

export async function adminPage({ req, res, params, query: q }) {
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("Referrer-Policy", "no-referrer");
  const user = await member(req);
  const [section = "overview", id = "", tab = "", extra] =
    params?.section || [];
  if (
    extra !== undefined ||
    ![
      "overview",
      "users",
      "products",
      "events",
      "sales",
      "purchases",
      "payouts",
      "activity",
    ].includes(section)
  )
    return missing;
  if (!user)
    return {
      redirect: {
        destination: "/login?next=" + encodeURIComponent(adminUrl(section)),
        permanent: false,
      },
    };
  if (!visibleSections(user).some(([key]) => key === section)) return missing;
  if (
    id &&
    (!/^[a-zA-Z0-9_-]{1,120}$/.test(id) ||
      ["overview", "activity", "sales"].includes(section))
  )
    return missing;
  if (
    tab &&
    (section !== "users" ||
      !["products", "events", "purchases", "sales", "payouts"].includes(tab))
  )
    return missing;
  const mode = paymentMode();
  const props = { user, section, id, tab, mode };
  if (section === "overview") Object.assign(props, await overview(user, mode));
  else if (section === "sales")
    Object.assign(
      props,
      await sales(
        mode,
        [7, 30, 90, 365].includes(Number(q.days)) ? Number(q.days) : 30,
      ),
    );
  else {
    if (id) {
      props.item = await record(section, id, mode);
      if (!props.item) return missing;
    }
    if (!id || tab) {
      const key = tab === "sales" ? "purchases" : tab || section;
      const filters = {
        q:
          typeof q.query === "string"
            ? q.query.replaceAll("\0", "").trim().slice(0, 100)
            : "",
        status: statusFilters[key]?.includes(q.status) ? q.status : "",
        page: Math.max(0, Math.min(10000, parseInt(q.page, 10) || 0)),
        owner: tab && tab !== "purchases" ? id : "",
        buyer: tab === "purchases" ? id : "",
        product:
          section === "purchases" && typeof q.product === "string"
            ? q.product.replaceAll("\0", "").slice(0, 100)
            : "",
      };
      Object.assign(props, { filters }, await list(key, filters, mode));
    }
  }
  return { props };
}

// A moderation hold is independent of a seller's decision to hide a listing.
// Releasing it never publishes a draft, reverses a refund or restores a banned seller.
export async function adminAction(user, { section, id, action, reason }) {
  check(user, "Sign in first.", 401);
  check(
    typeof id === "string" && /^[a-zA-Z0-9_-]{1,120}$/.test(id),
    "Choose a record.",
  );
  check(
    typeof reason === "string" &&
      reason.trim().length >= 3 &&
      reason.length <= 500 &&
      !reason.includes("\0"),
    "Record a reason.",
  );
  check(["products", "events", "users"].includes(section), "Choose a section.");
  const subject = section + ":" + id;
  return transaction(async (run) => {
    if (section === "users" && action === "signout") {
      check(
        can(user, "roles") && id !== user.id,
        "Superadmin access required for another account.",
        403,
      );
      const [target] = await run(
        "SELECT id FROM members WHERE id=$1 AND workos_id IS NOT NULL",
        id,
      );
      check(target, "User unavailable.", 404);
      await run("DELETE FROM auth_sessions WHERE member=$1", id);
    } else {
      check(can(user, "vendors"), "Vendor review access required.", 403);
      const managing =
        section === "products" &&
        ["delete", "restore", "unpublish"].includes(action);
      if (managing)
        check(can(user, "admin"), "Administrator access required.", 403);
      check(
        ["products", "events"].includes(section) &&
          (managing || ["block", "release", "note"].includes(action)),
        "Unknown listing operation.",
      );
      const event = section === "events";
      // Use the same lock order as vendor publication and suspension.
      const [owner] = await run(
        event
          ? "SELECT owner FROM ak_events WHERE id=$1"
          : "SELECT owner FROM products WHERE id=$1",
        id,
      );
      check(owner, "Listing unavailable.", 404);
      await lockVendor(run, owner.owner);
      const [listing] = await run(
        event
          ? "UPDATE ak_events SET changed=changed WHERE id=$1 RETURNING owner,state"
          : "UPDATE products SET published=published WHERE id=$1 RETURNING id,owner,published",
        id,
      );
      check(
        listing && listing.owner !== user.id,
        "Another reviewer must handle this listing.",
        403,
      );
      const key = "hold:" + subject;
      if (managing) {
        await changeListing(run, listing, user.id, action, true);
      } else if (action === "block") {
        check(
          !event || listing.state !== "cancelled",
          "Event already cancelled.",
          409,
        );
        const inserted = await run(
          "INSERT INTO ak_runtime(name,setting) VALUES($1,'1') ON CONFLICT DO NOTHING RETURNING name",
          key,
        );
        check(inserted.length, "Already blocked.", 409);
        if (event)
          await run(
            "UPDATE ak_events SET state='paused',changed=$1 WHERE id=$2 AND state='published'",
            Date.now(),
            id,
          );
        else await run("UPDATE products SET published=0 WHERE id=$1", id);
      } else if (action === "release") {
        const released = await run(
          "DELETE FROM ak_runtime WHERE name=$1 RETURNING name",
          key,
        );
        check(released.length, "Listing is not blocked.", 409);
      }
    }
    await run(
      "INSERT INTO ak_reviews VALUES($1,$2,$3,$4,$5,$6)",
      randomUUID(),
      user.id,
      action,
      subject,
      reason.trim(),
      Date.now(),
    );
    return { ok: true };
  });
}
