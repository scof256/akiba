import { member, query } from "../../../lib/db";
import { paymentMode, requireValue as check } from "../../../lib/ak-config";
import {
  saveEvent,
  changeEvent,
  checkIn,
  eventStats,
  checkAccess,
  attendeeRows,
} from "../../../lib/events";
import { reserve, cancel } from "../../../lib/event-bookings";
import {
  withCheckout,
  refreshOrder,
  pollTicket,
  ticketSweep,
} from "../../../lib/momo";
import { bookingFor } from "../../../lib/event-pages";

export const maxDuration = 60;
export const config = { api: { bodyParser: { sizeLimit: "1600kb" } } };
function csvCell(value) {
  const text = String(value).replace(/[\r\n]/g, " ");
  return (
    '"' +
    (/^\s*[=@+\-]/.test(text) ? "'" : "") +
    text.replaceAll('"', '""') +
    '"'
  );
}
export default async function handler(req, res) {
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  try {
    const action = req.query.action,
      id = String(req.query.id || "");
    if (action === "jobs") {
      check(
        req.method === "GET" &&
          process.env.CRON_SECRET &&
          req.headers.authorization === "Bearer " + process.env.CRON_SECRET,
        "Unauthorized.",
        401,
      );
      return res.json(await ticketSweep());
    }
    if (action === "cover") {
      check(["GET", "HEAD"].includes(req.method), "Method not allowed.", 405);
      const [row] = await query(
        "SELECT c.content,e.owner,e.state,(EXISTS(SELECT 1 FROM ak_vendor_applications v WHERE v.member=e.owner AND v.state='suspended') OR EXISTS(SELECT 1 FROM ak_runtime WHERE name='hold:events:'||e.id OR name='hold:vendors:'||e.owner)) AS blocked FROM ak_event_covers c JOIN ak_events e ON e.id=c.event_id WHERE c.id=$1",
        id,
      );
      check(
        row &&
          !row.blocked &&
          (row.state !== "draft" || (await member(req))?.id === row.owner),
        "Image unavailable.",
        404,
      );
      if (row.state !== "draft")
        res.setHeader("Cache-Control", "public, max-age=300");
      res.setHeader("Content-Type", "image/jpeg");
      return res.send(Buffer.from(row.content, "base64"));
    }
    const user = await member(req);
    check(user, "Sign in to continue.", 401);
    const read = ["status", "qr", "pdf", "attendees", "stats"].includes(action);
    check(req.method === (read ? "GET" : "POST"), "Method not allowed.", 405);
    const body = req.body || {};
    if (!read)
      check(
        req.headers["content-type"]?.split(";")[0] === "application/json" &&
          (!req.headers.origin ||
            new URL(req.headers.origin).host === req.headers.host),
        "Invalid request.",
        403,
      );
    if (["save", "manage"].includes(action))
      check(
        user.canSell ||
          (action === "save" &&
            body.publish === false &&
            user.roles.includes("vendor")),
        "Verify your seller details before publishing.",
        403,
      );
    if (action === "save") return res.json(await saveEvent(user, body));
    if (action === "reserve")
      return res.json(
        await withCheckout(await reserve(user, body), user, null, body.amount),
      );
    if (action === "manage") return res.json(await changeEvent(user, body));
    if (action === "checkin") return res.json(await checkIn(user, body));
    if (action === "cancel") {
      check(
        ["cancelEvent", "cancelOrder"].includes(body.action),
        "Unknown operation.",
      );
      return res.json(await cancel(user, body));
    }
    if (action === "attendees" || action === "stats") {
      const [e] = await query("SELECT id,owner FROM ak_events WHERE id=$1", id);
      await checkAccess(query, e, user, action === "stats");
      if (action === "stats") return res.json(await eventStats(id));
      const rows = await attendeeRows(id);
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader(
        "Content-Disposition",
        'attachment; filename="akiba-attendees.csv"',
      );
      return res.send(
        "Attendee,Ticket,Booking,Booked UTC,Admitted UTC\r\n" +
          rows
            .map((r) =>
              [
                r.attendee,
                r.tier,
                r.booking,
                new Date(Number(r.created)).toISOString(),
                r.checked ? new Date(Number(r.checked)).toISOString() : "",
              ]
                .map(csvCell)
                .join(","),
            )
            .join("\r\n"),
      );
    }
    if (action === "simulate" || action === "status") {
      const [order] = await query(
        "SELECT * FROM ak_orders WHERE id=$1 AND buyer=$2 AND stage='event'",
        id,
        user.id,
      );
      check(order, "Booking unavailable.", 404);
      if (action === "simulate")
        check(
          order.mode === "local" &&
            paymentMode() === "local" &&
            typeof body.approve === "boolean",
          "Simulation unavailable.",
          403,
        );
      if (action === "simulate")
        await refreshOrder(order, body.approve ? "COMPLETED" : "FAILED");
      else await pollTicket(order);
      const [row] = await query(
        "SELECT state FROM ak_bookings WHERE id=$1",
        id,
      );
      return res.json(row);
    }
    if (action === "qr" || action === "pdf") {
      const b = await bookingFor(id, user);
      check(b?.status === "confirmed", "No active ticket.", 404);
      const { makeQR, ticketPDF } = await import("../../../lib/event-print");
      if (action === "qr") {
        const pass = b.passes.find((p) => p.id === req.query.pass);
        check(pass, "Ticket unavailable.", 404);
        res.setHeader("Content-Type", "image/png");
        return res.send(await makeQR(pass.code));
      }
      res.setHeader("Content-Type", "application/pdf");
      res.setHeader(
        "Content-Disposition",
        'attachment; filename="akiba-tickets.pdf"',
      );
      return res.send(await ticketPDF(b));
    }
    return res.status(404).end();
  } catch (err) {
    if (!err.http) console.error("Ticket request failed", err.code || err.name);
    return res.status(err.http || 500).json({
      error: err.http
        ? err.message
        : "Unable to complete the request. Please try again.",
    });
  }
}
