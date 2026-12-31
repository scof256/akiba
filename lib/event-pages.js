import { sellerWalletSql } from "./seller-policy";
import { onHold } from "./vendors";
import { databaseConfigured } from "./database-config.mjs";
import { member, query } from "./db";
import { testCheckout, hostedCheckout, paymentMode } from "./ak-config";
import { shareOrigin } from "./app-origin.mjs";
import { walletFor } from "./vault";
import { inventory, inventories, eventStats, checkAccess } from "./events";

const uuid = /^[a-f0-9-]{36}$/;
const missing = { notFound: true };
const pageSize = 24;
const walletReady = `EXISTS (SELECT 1 FROM ak_wallets w WHERE w.member=e.owner AND ${sellerWalletSql}) AS wallet_ready`;
const eventFields =
  "e.id,e.title,e.organizer,e.cover,e.venue,e.starts,e.ends,e.state,e.opens,e.closes";
const bookingFields =
  "b.id AS booking,b.qty,b.amount,b.expires,b.mode,b.state AS status,b.created,t.name AS tier";
export async function bookingFor(id, user) {
  const [b] = await query(
    `SELECT ${eventFields},${bookingFields},e.contact,(SELECT network FROM ak_orders WHERE id=b.id) AS network FROM ak_bookings b JOIN ak_ticket_types t ON t.id=b.type_id JOIN ak_events e ON e.id=b.event_id WHERE b.id=$1 AND b.buyer=$2`,
    id,
    user.id,
  );
  if (!b) return null;
  b.passes =
    b.status === "confirmed"
      ? await query(
          "SELECT id,attendee,checked,code FROM ak_passes WHERE booking=$1 ORDER BY id",
          id,
        )
      : [];
  return b;
}
export async function loadEvents({ req, res, params, query: q }) {
  res.setHeader("Cache-Control", "private,no-store");
  res.setHeader("Referrer-Policy", "same-origin");
  const parts = params.parts || [];
  const [section, sub] = parts;
  if (parts.length > 2) return missing;
  let view;
  if (!section) view = "browse";
  else if (section === "tickets" && (!sub || uuid.test(sub)))
    view = sub ? "receipt" : "tickets";
  else if (!sub && ["new", "manage"].includes(section)) view = section;
  else if (
    uuid.test(section) &&
    (!sub || ["manage", "door", "edit"].includes(sub))
  )
    view = sub === "manage" ? "organizer" : sub || "event";
  else return missing;
  const user = await member(req);
  const path = "/events" + (parts.length ? "/" + parts.join("/") : "");
  if (!user && !["browse", "event"].includes(view))
    return {
      redirect: {
        destination: "/login?next=" + encodeURIComponent(path),
        permanent: false,
      },
    };
  if (
    ["new", "edit", "organizer"].includes(view) &&
    !user?.roles.includes("vendor")
  )
    return { redirect: { destination: "/account?apply=1", permanent: false } };
  const now = Date.now();
  const page = Math.max(1, Math.min(100000, parseInt(q.page, 10) || 1));
  const offset = (page - 1) * pageSize;
  const search = String(q.q || "")
    .trim()
    .slice(0, 100);
  const filter = ["week", "free"].includes(q.filter) ? q.filter : "all";
  const props = {
    user,
    now,
    view,
    mode: testCheckout() ? "disabled" : paymentMode(),
    hosted: hostedCheckout(),
    path,
    origin: shareOrigin(req.headers) || "",
    search,
    filter,
    page,
    more: false,
  };
  const listing = (rows) => {
    props.more = rows.length > pageSize;
    props.rows = rows.slice(0, pageSize);
  };
  if (view === "browse") {
    if (!databaseConfigured()) listing([]);
    else
      listing(
        await query(
          `SELECT ${eventFields},${walletReady},e.capacity
     FROM ak_events e WHERE e.state='published' AND e.ends>$1
     AND lower(e.title||' '||e.venue||' '||e.organizer) LIKE lower($2)
     ${filter === "free" ? "AND EXISTS(SELECT 1 FROM ak_ticket_types WHERE event_id=e.id AND price=0)" : filter === "week" ? "AND e.starts<CAST($1 AS BIGINT)+604800000" : ""}
     ORDER BY e.starts,e.id LIMIT 25 OFFSET $3`,
          now,
          "%" + search + "%",
          offset,
        ),
      );
  } else if (view === "new") props.wallet = await walletFor(user);
  else if (view === "manage") {
    listing(
      await query(
        `SELECT ${eventFields},${walletReady},e.capacity,CASE WHEN e.owner=$1 THEN 1 ELSE 0 END AS mine
     FROM ak_events e WHERE e.owner=$1 OR EXISTS(SELECT 1 FROM ak_event_staff WHERE event_id=e.id AND email=$2)
     ORDER BY e.created DESC,e.id LIMIT 25 OFFSET $3`,
        user.id,
        user.email.toLowerCase(),
        offset,
      ),
    );
  } else if (view === "tickets") {
    listing(
      await query(
        `SELECT ${eventFields},${bookingFields} FROM ak_bookings b JOIN ak_events e ON e.id=b.event_id JOIN ak_ticket_types t ON t.id=b.type_id WHERE b.buyer=$1 ORDER BY b.created DESC,b.id LIMIT 25 OFFSET $2`,
        user.id,
        offset,
      ),
    );
  } else if (view === "receipt") {
    props.booking = await bookingFor(sub, user);
    if (!props.booking) return missing;
  } else {
    const [e] = await query(
      `SELECT e.*,${walletReady} FROM ak_events e WHERE e.id=$1`,
      section,
    );
    if (!e) return missing;
    const mine = user?.id === e.owner;
    if (view === "event") {
      if (!mine && (await onHold(query, "events", e.id))) return missing;
      if (
        !mine &&
        (e.state === "draft" ||
          (e.state === "paused" &&
            (
              await query(
                "SELECT 1 FROM ak_vendor_applications WHERE member=$1 AND state='suspended' UNION ALL SELECT 1 FROM ak_runtime WHERE name='hold:vendors:'||$1",
                e.owner,
              )
            ).length))
      )
        return missing;
    } else {
      try {
        await checkAccess(query, e, user, view === "door");
      } catch (err) {
        if (err.http === 404) return missing;
        throw err;
      }
    }
    if ((view === "edit" || view === "organizer") && !user.canSell) {
      if (e.state !== "draft")
        return {
          redirect: { destination: "/account?apply=1", permanent: false },
        };
      if (view === "organizer")
        return {
          redirect: {
            destination: "/events/" + e.id + "/edit",
            permanent: false,
          },
        };
    }
    props.mine = mine;
    e.paidReady = props.mode !== "disabled" && !!e.wallet_ready;
    delete e.wallet_ready;
    delete e.owner;
    props.event = { ...e, ...(await inventory(query, e, now)) };
    if (view === "edit" || view === "organizer") {
      props.locked = !!(
        await query("SELECT 1 FROM ak_bookings WHERE event_id=$1 LIMIT 1", e.id)
      ).length;
      if (view === "edit") {
        if (props.locked || e.state === "cancelled") return missing;
        props.wallet = await walletFor(user);
      } else {
        props.stats = await eventStats(e.id);
        props.staff = await query(
          "SELECT email FROM ak_event_staff WHERE event_id=$1",
          e.id,
        );
        const [sums] = await query(
          "SELECT coalesce(sum(amount),0) AS gross FROM ak_bookings WHERE event_id=$1 AND state='confirmed'",
          e.id,
        );
        props.gross = Number(sums.gross);
        listing(
          await query(
            `SELECT ${bookingFields},b.names,b.refund_id,m.email,
        (SELECT count(*) FROM ak_passes p WHERE p.booking=b.id AND p.checked IS NOT NULL) AS admitted
        FROM ak_bookings b JOIN members m ON m.id=b.buyer JOIN ak_ticket_types t ON t.id=b.type_id
        WHERE b.event_id=$1 AND lower(b.names||' '||m.email||' '||b.id) LIKE lower($2)
        ORDER BY b.created DESC,b.id LIMIT 25 OFFSET $3`,
            e.id,
            "%" + search + "%",
            offset,
          ),
        );
      }
    } else if (view === "door") props.stats = await eventStats(e.id);
    else if (user) {
      const [existing] = await query(
        "SELECT id FROM ak_bookings WHERE event_id=$1 AND buyer=$2 AND state='pending' AND expires>$3",
        e.id,
        user.id,
        now,
      );
      props.pending = existing?.id || null;
    }
  }
  if (view === "browse" || view === "manage") {
    const stock = await inventories(query, props.rows, now);
    props.rows.forEach((e, i) => {
      const { types, remaining } = stock[i];
      e.remaining = remaining;
      e.paidReady = props.mode !== "disabled" && !!e.wallet_ready;
      delete e.wallet_ready;
      e.paidOnly =
        types.some((t) => t.price && t.remaining) &&
        !types.some((t) => !t.price && t.remaining);
      if (view === "manage") e.sold = types.reduce((n, t) => n + t.sold, 0);
      else {
        e.price = types.find((t) => t.remaining)?.price ?? null;
        e.mixed = types.some((t) => t.price > 0);
      }
    });
  }
  return { props };
}
