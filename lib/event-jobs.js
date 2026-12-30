import { query, transaction } from "./db";
import { paymentMode, requireValue as check } from "./ak-config";
import { gateway, post } from "./momo-gateway";
import { configured } from "./mail";
import { appOrigin } from "./app-origin.mjs";

export async function notifyBuyer(run, id, kind) {
  await run(
    "INSERT INTO ak_ticket_mail(booking,kind) VALUES($1,$2) ON CONFLICT DO NOTHING",
    id,
    kind,
  );
}
async function email(row) {
  const now = Date.now();
  const claimed = await query(
    "UPDATE ak_ticket_mail SET attempted=$1 WHERE booking=$2 AND kind=$3 AND sent IS NULL AND attempted<$4 AND EXISTS(SELECT 1 FROM ak_bookings WHERE id=$2 AND state=$3) RETURNING booking",
    now,
    row.id,
    row.kind,
    now - 60000,
  );
  if (!claimed.length) return;
  const message = {
    confirmed: "Your tickets are ready",
    cancelled: "Your reservation was cancelled",
    refunding: "Your booking was cancelled. A refund is pending",
    refunded: "Your refund was confirmed",
  }[row.kind];
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST",
    signal: AbortSignal.timeout(6000),
    redirect: "error",
    headers: {
      Authorization: "Bearer " + process.env.RESEND_API_KEY,
      "Content-Type": "application/json",
      "Idempotency-Key": row.kind + "-" + row.id,
    },
    body: JSON.stringify({
      from: process.env.MAIL_FROM,
      to: row.email,
      subject: "AKIBA · " + message,
      text: [
        message + ".",
        row.title,
        "Sign in to see your booking and its current status.",
        appOrigin() + "/events/tickets/" + row.id,
      ].join("\n\n"),
    }),
  });
  if (!r.ok) throw Error("Receipt unavailable");
  await query(
    "UPDATE ak_ticket_mail SET sent=$1 WHERE booking=$2 AND kind=$3",
    Date.now(),
    row.id,
    row.kind,
  );
}

async function refund(b) {
  const claim = await query(
    "UPDATE ak_bookings SET attempted=$1 WHERE id=$2 AND state='refunding' AND attempted<$3 AND refund_id=$4 RETURNING id",
    Date.now(),
    b.id,
    Date.now() - 30000,
    b.refund_id,
  );
  if (!claim.length) return;
  let outcome = "COMPLETED";
  // A hosted collection is never a pawaPay deposit. Queue a manual
  // KaCyberPay refund for a payments reviewer without moving any funds.
  if (b.network === "kacyber") outcome = "FAILED";
  else if (b.mode !== "local") {
    const read = () => gateway("refunds/" + b.refund_id);
    let result = await read();
    if (result.status === "NOT_FOUND") {
      const request = await gateway("refunds", {
        refundId: b.refund_id,
        depositId: b.id,
        amount: String(b.amount),
        currency: "UGX",
      });
      if (request.status === "REJECTED") outcome = "FAILED";
      else result = await read();
    }
    if (outcome !== "FAILED") {
      if (result.status !== "FOUND") return;
      const d = result.data;
      check(
        d.refundId === b.refund_id &&
          (!d.depositId || d.depositId === b.id) &&
          d.country === "UGA" &&
          d.currency === "UGX" &&
          Number(d.amount) === b.amount,
        "Refund needs review.",
        409,
      );
      outcome = d.status;
    }
  }
  if (!["COMPLETED", "FAILED"].includes(outcome)) return;
  await transaction(async (run) => {
    const changed = await run(
      "UPDATE ak_bookings SET state=$1 WHERE id=$2 AND state='refunding' AND refund_id=$3 RETURNING id",
      outcome === "COMPLETED" ? "refunded" : "review",
      b.id,
      b.refund_id,
    );
    if (!changed.length || outcome === "FAILED") return;
    await post(run, "refund:" + b.refund_id, b.id, [
      ["refunds", -b.amount],
      ["collections", b.amount],
    ]);
    await notifyBuyer(run, b.id, "refunded");
  });
}

// Work persists when a request ends. The original refund reference is reused
// even if the provider accepted a request but the HTTP response was lost.
export async function eventJobs(id = "") {
  const batch = async (rows, work) =>
    (await Promise.allSettled(rows.map(work))).filter(
      (r) => r.status === "rejected",
    ).length;
  const mode = paymentMode();
  let errors = 0;
  if (mode !== "disabled") {
    const due = await query(
      "SELECT b.id,b.refund_id,b.amount,b.mode,o.network FROM ak_bookings b JOIN ak_orders o ON o.id=b.id WHERE b.state='refunding' AND b.mode=$1 AND b.attempted<$2 AND ($3='' OR b.id=$3) ORDER BY b.attempted LIMIT 6",
      mode,
      Date.now() - 30000,
      id,
    );
    errors += await batch(due, refund);
  }
  if (configured()) {
    const mail = await query(
      "SELECT b.id,m.email,e.title,q.kind FROM ak_ticket_mail q JOIN ak_bookings b ON b.id=q.booking JOIN members m ON m.id=b.buyer JOIN ak_events e ON e.id=b.event_id WHERE q.sent IS NULL AND q.attempted<$1 AND ($2='' OR b.id=$2) AND b.state=q.kind AND b.mode IN ('live','free') ORDER BY q.attempted LIMIT 6",
      Date.now() - 60000,
      id,
    );
    errors += await batch(mail, email);
  }
  return errors;
}
