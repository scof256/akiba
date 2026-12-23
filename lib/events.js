import { describe } from "./commerce.mjs";
import { randomUUID } from "node:crypto";
import { query, transaction } from "./db";
import { requireValue as check } from "./ak-config";
import { gateWindow } from "./event-format";
import { checkMode } from "./vault";

export const emailPattern = /^[\w.!$'*+\-]+@[\w.-]+\.[a-z]{2,}$/i;
export function field(value, limit, label, multiline = false) {
  const s = typeof value === "string" ? value.trim() : "";
  check(
    s &&
      s.length <= limit &&
      (multiline || !/[\r\n\t]/.test(s)) &&
      !/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(s),
    "Check " + label + ".",
  );
  return s;
}
function date(input) {
  check(
    /^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(input),
    "Use a valid date and time.",
  );
  const n = Date.parse(input + ":00+03:00");
  check(
    Number.isFinite(n) &&
      new Date(n + 10800000).toISOString().slice(0, 16) === input,
    "Invalid date.",
  );
  return n;
}
function capacity(n) {
  check(
    Number.isInteger(n) && n >= 1 && n <= 100000,
    "Capacity must be between 1 and 100,000.",
  );
  return n;
}
export async function audit(run, event, user, action, subject = "") {
  await run(
    "INSERT INTO ak_event_log VALUES($1,$2,$3,$4,$5,$6)",
    randomUUID(),
    event,
    user,
    action,
    subject,
    Date.now(),
  );
}
// A write on the parent serializes capacity decisions, settlement, cancellations
// and check-in on PostgreSQL. SQLite uses the transaction's BEGIN IMMEDIATE.
export async function lockEvent(run, id) {
  const [e] = await run(
    "UPDATE ak_events SET changed=changed WHERE id=$1 RETURNING *",
    id,
  );
  check(e, "Event unavailable.", 404);
  return e;
}
export async function checkAccess(run, e, user, door = false) {
  if (e?.owner === user.id) return;
  check(
    door &&
      e &&
      (
        await run(
          "SELECT 1 FROM ak_event_staff WHERE event_id=$1 AND email=$2",
          e.id,
          user.email.toLowerCase(),
        )
      ).length,
    "Event unavailable.",
    404,
  );
}
export async function inventory(run, e, now) {
  return (await inventories(run, [e], now))[0];
}
export async function inventories(run, events, now) {
  if (!events.length) return [];
  const keys = events.map((_, i) => "$" + (i + 2)).join(",");
  const rows = await run(
    `SELECT t.event_id,t.id,t.name,t.price,t.capacity,
 coalesce(sum(CASE WHEN b.state='confirmed' THEN b.qty ELSE 0 END),0) AS sold,
 coalesce(sum(CASE WHEN b.state='pending' AND b.expires>$1 THEN b.qty ELSE 0 END),0) AS held
 FROM ak_ticket_types t LEFT JOIN ak_bookings b ON b.type_id=t.id
 WHERE t.event_id IN (${keys}) GROUP BY t.event_id,t.id,t.name,t.price,t.capacity ORDER BY t.price,t.name`,
    now,
    ...events.map((e) => e.id),
  );
  return events.map((e) =>
    availability(
      e,
      rows.filter((t) => t.event_id === e.id),
    ),
  );
}
function availability(e, types) {
  const used = types.reduce((n, t) => n + Number(t.sold) + Number(t.held), 0);
  let remaining = 0;
  for (const t of types) {
    t.sold = Number(t.sold);
    t.held = Number(t.held);
    t.remaining = Math.max(
      0,
      Math.min(e.capacity - used, t.capacity - t.sold - t.held),
    );
    remaining += t.remaining;
  }
  return {
    types,
    remaining: Math.max(0, Math.min(e.capacity - used, remaining)),
  };
}
async function requireWallet(run, member) {
  await checkMode(run);
  check(
    (
      await run(
        "SELECT 1 FROM ak_wallets WHERE member=$1 AND suspended=0",
        member,
      )
    ).length,
    "Connect a payout wallet before publishing paid tickets.",
    403,
  );
}
async function processFlyer(data) {
  check(
    typeof data === "string" && data.length < 1500000,
    "Choose a smaller cover image.",
  );
  const { default: sharp } = await import("sharp");
  try {
    const bytes = Buffer.from(data, "base64");
    // Browser uploads are converted to JPEG. Decode and re-encode on the server
    // to enforce dimensions, strip metadata and reject other kinds of files.
    if (bytes[0] !== 255 || bytes[1] !== 216) throw Error();
    const jpeg = await sharp(bytes, { limitInputPixels: 4000000 })
      .rotate()
      .resize(1200, 630, { fit: "cover" })
      .jpeg({ quality: 83 })
      .toBuffer();
    return jpeg.toString("base64");
  } catch {
    check(false, "Choose a valid photo for your cover.");
  }
}

export async function saveEvent(user, body) {
  const id = body.id ? String(body.id) : randomUUID(),
    now = Date.now();
  const title = field(body.title, 110, "the event title"),
    organizer = field(body.organizer, 80, "the organizer"),
    venue = field(body.venue, 220, "the venue"),
    description = describe(
      "",
      title,
      field(body.description, 4000, "the description", true),
      false,
    );
  const contact = field(
    body.contact,
    254,
    "your public contact email",
  ).toLowerCase();
  check(emailPattern.test(contact), "Enter a public contact email.");
  let cover = String(body.cover || "").trim();
  check(
    !cover ||
      (cover.length <= 1500 &&
        URL.canParse(cover) &&
        new URL(cover).protocol === "https:"),
    "Use an HTTPS cover image URL.",
  );
  const starts = date(body.starts),
    ends = date(body.ends),
    opens = body.opens ? date(body.opens) : now,
    closes = body.closes ? date(body.closes) : starts;
  check(
    starts > now &&
      starts < ends &&
      opens < closes &&
      closes <= ends &&
      closes > now,
    "Check the event times and ticket sales window.",
  );
  const limit = capacity(body.capacity),
    types = body.types;
  check(
    Array.isArray(types) && types.length >= 1 && types.length <= 12,
    "Provide 1 to 12 ticket types.",
  );
  const seen = new Set();
  for (const t of types) {
    t.name = field(t?.name, 48, "the ticket type");
    check(!seen.has(t.name.toLowerCase()), "Use distinct ticket names.");
    seen.add(t.name.toLowerCase());
    check(
      capacity(t.capacity) <= limit,
      "Ticket capacity cannot exceed venue capacity.",
    );
    check(
      Number.isInteger(t.price) &&
        (t.price === 0 || (t.price >= 1000 && t.price <= 10000000)),
      "Use whole UGX 1,000–10,000,000 or zero for free admission.",
    );
  }
  const state = body.publish === true ? "published" : "draft";
  const image = body.flyer ? await processFlyer(body.flyer) : null;
  const imageID = image ? randomUUID() : null;
  if (image) cover = "/api/events/cover?id=" + imageID;
  await transaction(async (run) => {
    if (state === "published" && types.some((t) => t.price))
      await requireWallet(run, user.id);
    if (body.id) {
      const e = await lockEvent(run, id);
      await checkAccess(run, e, user);
      check(
        e.state !== "cancelled" &&
          !(
            await run("SELECT 1 FROM ak_bookings WHERE event_id=$1 LIMIT 1", id)
          ).length,
        "Event details are locked after the first reservation.",
        409,
      );
      if (
        !cover &&
        body.keepImage === true &&
        e.cover.startsWith("/api/events/cover?")
      )
        cover = e.cover;
      else await run("DELETE FROM ak_event_covers WHERE event_id=$1", id);
      await run("DELETE FROM ak_ticket_types WHERE event_id=$1", id);
      await run(
        "UPDATE ak_events SET title=$1,organizer=$2,venue=$3,description=$4,cover=$5,contact=$6,starts=$7,ends=$8,opens=$9,closes=$10,capacity=$11,state=$12,changed=$13 WHERE id=$14",
        title,
        organizer,
        venue,
        description,
        cover,
        contact,
        starts,
        ends,
        opens,
        closes,
        limit,
        state,
        now,
        id,
      );
    } else {
      await run(
        "INSERT INTO ak_events VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$15)",
        id,
        user.id,
        title,
        organizer,
        venue,
        description,
        cover,
        contact,
        starts,
        ends,
        opens,
        closes,
        limit,
        state,
        now,
      );
    }
    if (image)
      await run(
        "INSERT INTO ak_event_covers(id,event_id,content) VALUES($1,$2,$3)",
        imageID,
        id,
        image,
      );
    for (const t of types)
      await run(
        "INSERT INTO ak_ticket_types VALUES($1,$2,$3,$4,$5)",
        randomUUID(),
        id,
        t.name,
        t.price,
        t.capacity,
      );
    await audit(run, id, user.id, state);
  });
  return { id };
}

export async function changeEvent(user, body) {
  const id = String(body.id);
  return transaction(async (run) => {
    const e = await lockEvent(run, id);
    await checkAccess(run, e, user);
    if (["staff", "remove"].includes(body.action)) {
      const email = field(body.email, 254, "staff email").toLowerCase();
      check(
        emailPattern.test(email) && email !== user.email.toLowerCase(),
        "Enter the email of another staff member.",
      );
      if (body.action === "staff")
        await run(
          "INSERT INTO ak_event_staff VALUES($1,$2) ON CONFLICT DO NOTHING",
          id,
          email,
        );
      else
        await run(
          "DELETE FROM ak_event_staff WHERE event_id=$1 AND email=$2",
          id,
          email,
        );
      await audit(run, id, user.id, body.action, email);
    } else {
      const publishing = body.action === "publish";
      if (
        publishing &&
        (
          await run(
            "SELECT 1 FROM ak_ticket_types WHERE event_id=$1 AND price>0",
            id,
          )
        ).length
      )
        await requireWallet(run, user.id);
      check(
        (publishing
          ? ["draft", "paused"].includes(e.state)
          : body.action === "pause" && e.state === "published") &&
          Date.now() < Number(e.closes),
        "Sales cannot be changed.",
        409,
      );
      await run(
        "UPDATE ak_events SET state=$1,changed=$2 WHERE id=$3",
        publishing ? "published" : "paused",
        Date.now(),
        id,
      );
      await audit(run, id, user.id, body.action);
    }
    return { ok: true };
  });
}

export async function checkIn(user, body) {
  const code = String(body.code || "")
    .toUpperCase()
    .replace(/[\s-]/g, "");
  check(/^[0-9A-F]{32}$/.test(code), "Enter or scan an AKIBA ticket code.");
  return transaction(async (run) => {
    const e = await lockEvent(run, String(body.id)),
      now = Date.now();
    await checkAccess(run, e, user, true);
    check(
      ["published", "paused"].includes(e.state) &&
        now >= Number(e.starts) - gateWindow &&
        now < Number(e.ends),
      "Check-in opens four hours before the event and closes at the end.",
      409,
    );
    const [pass] = await run(
      "SELECT p.id,p.attendee,p.checked,t.name FROM ak_passes p JOIN ak_bookings b ON b.id=p.booking JOIN ak_ticket_types t ON t.id=b.type_id WHERE p.code=$1 AND b.event_id=$2 AND b.state='confirmed'",
      code,
      e.id,
    );
    check(pass, "Ticket is invalid, cancelled or for another event.", 404);
    check(
      !pass.checked,
      "Already admitted at " +
        new Date(Number(pass.checked)).toLocaleTimeString("en-GB", {
          timeZone: "Africa/Kampala",
        }) +
        " EAT.",
      409,
    );
    const admitted = await run(
      "UPDATE ak_passes SET checked=$1,checker=$2 WHERE id=$3 AND checked IS NULL RETURNING id",
      now,
      user.id,
      pass.id,
    );
    check(admitted.length, "Already admitted.", 409);
    await audit(run, e.id, user.id, "admit", pass.id);
    return { attendee: pass.attendee, tier: pass.name, checked: now };
  });
}

export async function attendeeRows(id) {
  return query(
    "SELECT p.attendee,t.name AS tier,b.id AS booking,b.created,p.checked FROM ak_passes p JOIN ak_bookings b ON b.id=p.booking JOIN ak_ticket_types t ON t.id=b.type_id WHERE b.event_id=$1 AND b.state='confirmed' ORDER BY p.attendee,p.id",
    id,
  );
}
export async function eventStats(id) {
  const [row] = await query(
    "SELECT count(*) AS sold,count(p.checked) AS admitted FROM ak_passes p JOIN ak_bookings b ON p.booking=b.id WHERE b.event_id=$1 AND b.state='confirmed'",
    id,
  );
  return { sold: Number(row.sold), admitted: Number(row.admitted) };
}
