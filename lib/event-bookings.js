import { sellerWalletSql } from "./seller-policy";
import { randomUUID, randomBytes } from "node:crypto";
import { transaction, digest } from "./db";
import {
  testCheckout,
  hostedCheckout,
  paymentMode,
  requireValue as check,
} from "./ak-config";
import { inventory, lockEvent, audit, checkAccess, field } from "./events";
import { checkMode } from "./vault";
import { networks, phoneNumber, split } from "./uganda";
import { holdMs, maxTickets } from "./event-format";
import { post, start } from "./momo-gateway";
import { eventJobs, notifyBuyer } from "./event-jobs";

async function issue(run, b) {
  await run("UPDATE ak_bookings SET state='confirmed' WHERE id=$1", b.id);
  for (const name of JSON.parse(b.names)) {
    await run(
      "INSERT INTO ak_passes(id,booking,attendee,code) VALUES($1,$2,$3,$4)",
      randomUUID(),
      b.id,
      name,
      randomBytes(16).toString("hex").toUpperCase(),
    );
  }
  await notifyBuyer(run, b.id, "confirmed");
}

export async function reserve(user, body) {
  check(
    typeof body.key === "string" && /^[a-f0-9-]{36}$/.test(body.key),
    "Missing booking key.",
  );
  check(
    Array.isArray(body.names) &&
      body.names.length > 0 &&
      body.names.length <= maxTickets,
    "Choose one to ten tickets.",
  );
  const names = JSON.stringify(
    body.names.map((n) => field(n, 80, "attendee names")),
  );
  const qty = body.names.length,
    key = digest("tickets:" + user.id + ":" + body.key);
  const phone = phoneNumber(body.phone),
    network = hostedCheckout() ? "kacyber" : body.network;
  if (body.amount !== 0) {
    check(!testCheckout(), "Sandbox checkout is for product tests only.", 403);
    await checkMode();
  }
  const booking = await transaction(async (run) => {
    const e = await lockEvent(run, String(body.event)),
      now = Date.now();
    const [previous] = await run(
      "SELECT id,event_id,type_id,names,amount FROM ak_bookings WHERE request_key=$1 AND buyer=$2",
      key,
      user.id,
    );
    if (previous) {
      if (hostedCheckout())
        check(
          previous.event_id === e.id &&
            previous.type_id === body.type &&
            previous.names === names &&
            previous.amount === body.amount,
          "This booking reference belongs to another reservation. Refresh the event.",
          409,
        );
      return { id: previous.id };
    }
    check(
      e.state === "published" &&
        now >= Number(e.opens) &&
        now < Number(e.closes),
      "Sales are closed.",
      409,
    );
    const { types } = await inventory(run, e, now);
    const tier = types.find((t) => t.id === body.type);
    check(
      tier && tier.remaining >= qty,
      "Not enough tickets available. Refresh and try again.",
      409,
    );
    const amount = qty * tier.price,
      mode = amount ? paymentMode() : "free";
    check(amount === body.amount, "Price changed. Reload the event.", 409);
    const [current] = await run(
      "SELECT coalesce(sum(qty),0) AS n, count(CASE WHEN state='pending' THEN 1 END) AS holds FROM ak_bookings WHERE buyer=$1 AND event_id=$2 AND (state='confirmed' OR (state='pending' AND expires>$3))",
      user.id,
      e.id,
      now,
    );
    check(
      !Number(current.holds),
      "Finish the pending payment in My tickets first.",
      409,
    );
    check(
      Number(current.n) + qty <= maxTickets,
      "Limit of ten tickets per account per event.",
      409,
    );
    const [recent] = await run(
      "SELECT count(*) AS n FROM ak_bookings WHERE buyer=$1 AND created>$2",
      user.id,
      now - 60000,
    );
    check(Number(recent.n) < 8, "Too many requests. Wait a minute.", 429);
    if (amount) {
      check(
        mode !== "disabled" &&
          phone &&
          (hostedCheckout() ||
            (typeof network === "string" && Object.hasOwn(networks, network))),
        hostedCheckout()
          ? "Enter a Ugandan mobile number."
          : "Choose a network and a Ugandan Mobile Money number.",
      );
      const [wallet] = await run(
        `SELECT w.phone FROM ak_wallets w WHERE w.member=$1 AND ${sellerWalletSql}`,
        e.owner,
      );
      check(
        wallet && wallet.phone !== phone && user.id !== e.owner,
        "This purchase is unavailable.",
        403,
      );
      const [attempts] = await run(
        "SELECT count(*) AS n FROM ak_orders WHERE phone=$1 AND created>$2",
        phone,
        now - 60000,
      );
      check(
        Number(attempts.n) < 5,
        "Too many payment requests. Wait a minute.",
        429,
      );
    }
    const id = randomUUID(),
      expires = Math.min(now + holdMs, Number(e.ends));
    await run(
      "INSERT INTO ak_bookings(id,event_id,type_id,buyer,names,qty,amount,request_key,state,created,expires,mode) VALUES($1,$2,$3,$4,$5,$6,$7,$8,'pending',$9,$10,$11)",
      id,
      e.id,
      tier.id,
      user.id,
      names,
      qty,
      amount,
      key,
      now,
      expires,
      mode,
    );
    if (amount) {
      await run(
        "INSERT INTO ak_orders(id,owner,product,buyer,browser,buyer_name,phone,network,tier,asset,stage,total,amount,mode,status,created,request_key) VALUES($1,$2,$3,$4,'',$5,$6,$7,$8,$9,'event',$10,$10,$11,'pending',$12,$13)",
        id,
        e.owner,
        e.id,
        user.id,
        body.names[0],
        phone,
        network,
        tier.name,
        tier.id,
        amount,
        mode,
        now,
        key,
      );
    } else await issue(run, { id, names });
    return { id, amount, created: true };
  });
  if (hostedCheckout() && booking.amount) return { id: booking.id };
  if (booking.created && booking.amount) {
    const response = await start({
      id: booking.id,
      phone,
      network,
      amount: booking.amount,
    }).catch((err) => (err.rejected ? "REJECTED" : "UNKNOWN"));
    if (response === "REJECTED")
      await settleEvent(
        { product: String(body.event), id: booking.id },
        "FAILED",
      );
  } else if (booking.created) await eventJobs(booking.id).catch(() => {});
  return { id: booking.id };
}

export async function settleEvent(order, outcome) {
  if (!["FAILED", "COMPLETED"].includes(outcome)) return;
  await transaction(async (run) => {
    const e = await lockEvent(run, order.product),
      now = Date.now();
    const [b] = await run(
      "SELECT * FROM ak_bookings WHERE id=$1 AND event_id=$2",
      order.id,
      e.id,
    );
    check(b, "Unknown booking.", 404);
    const updated = await run(
      "UPDATE ak_orders SET status=$1,paid=$2 WHERE id=$3 AND stage='event' AND status='pending' RETURNING amount",
      outcome === "FAILED" ? "failed" : "paid",
      outcome === "FAILED" ? null : now,
      b.id,
    );
    if (!updated.length) return;
    if (outcome === "FAILED") {
      await run(
        "UPDATE ak_bookings SET state='failed' WHERE id=$1 AND state='pending'",
        b.id,
      );
      return;
    }
    check(b.amount === updated[0].amount, "Payment requires review.", 409);
    const [wallet] = await run(
      "SELECT * FROM ak_wallets WHERE member=$1 AND suspended=0",
      e.owner,
    );
    if (
      !wallet ||
      e.state === "cancelled" ||
      b.state !== "pending" ||
      now >= Number(b.expires)
    ) {
      // Late payments were never allocated to an organizer.
      await run(
        "UPDATE ak_bookings SET state='refunding',refund_id=$1 WHERE id=$2",
        randomUUID(),
        b.id,
      );
      await post(run, "sale:" + b.id, b.id, [
        ["collections", -b.amount],
        ["refunds", b.amount],
      ]);
      await notifyBuyer(run, b.id, "refunding");
      return;
    }
    // Confirm only a live hold. Expired seats may have been sold to another buyer.
    await issue(run, b);
    const { creator, platform } = split(b.amount, false);
    await post(run, "sale:" + b.id, b.id, [
      ["collections", -b.amount],
      ["platform", platform],
      ["escrow", creator, e.owner],
    ]);
    await run(
      "INSERT INTO ak_licenses(id,order_id,issued) VALUES($1,$2,$3)",
      randomUUID(),
      b.id,
      now,
    );
    await run(
      "INSERT INTO ak_transfers VALUES($1,$2,$3,'creator',$4,$5,$6,'held',$7,$8)",
      randomUUID(),
      b.id,
      e.owner,
      creator,
      wallet.phone,
      wallet.network,
      Number(e.ends) + 86400000,
      now,
    );
  });
  await eventJobs(order.id).catch(() => {});
}

export async function cancel(user, body) {
  const id = String(body.event),
    whole = body.action === "cancelEvent";
  await transaction(async (run) => {
    const e = await lockEvent(run, id);
    await checkAccess(run, e, user);
    check(
      e.state !== "cancelled" && Date.now() < Number(whole ? e.starts : e.ends),
      "Cancellation window closed.",
      409,
    );
    const booking = whole ? "" : field(body.booking, 36, "booking reference");
    if (!whole) {
      const active = await run(
        "SELECT 1 FROM ak_bookings WHERE event_id=$1 AND id=$2 AND state IN ('confirmed','pending')",
        id,
        booking,
      );
      check(active.length, "No active reservation.", 409);
    }
    const used = await run(
      "SELECT 1 FROM ak_passes p JOIN ak_bookings b ON b.id=p.booking WHERE b.event_id=$1 AND ($2='' OR b.id=$2) AND p.checked IS NOT NULL LIMIT 1",
      id,
      booking,
    );
    check(!used.length, "A ticket was already used.", 409);
    if (whole)
      await run(
        "UPDATE ak_events SET state='cancelled',changed=$1 WHERE id=$2",
        Date.now(),
        id,
      );
    await voidBookings(run, id, booking);
    await audit(run, id, user.id, body.action, whole ? id : booking);
  });
  await eventJobs(whole ? "" : body.booking).catch(() => {});
  return { ok: true };
}

// The event lock protects the entire operation. Use set operations so large
// events do not need a separate database round trip for every guest.
async function voidBookings(run, id, booking) {
  const paid = `SELECT b.id FROM ak_bookings b WHERE b.event_id=$1 AND ($2='' OR b.id=$2)
   AND b.state='confirmed' AND b.amount>0`;
  const invalid = await run(
    `SELECT 1 FROM ak_bookings b
   LEFT JOIN ak_transfers t ON t.order_id=b.id AND t.role='creator'
   LEFT JOIN ak_licenses l ON l.order_id=b.id
   WHERE b.id IN (${paid}) AND (t.status IS NULL OR t.status<>'held' OR l.id IS NULL OR l.revoked<>0) LIMIT 1`,
    id,
    booking,
  );
  check(!invalid.length, "Funds already released. Contact support.", 409);
  const now = Date.now();
  await run(
    `UPDATE ak_transfers SET status='cancelled',updated=$3 WHERE role='creator' AND order_id IN (${paid})`,
    id,
    booking,
    now,
  );
  await run(
    `UPDATE ak_licenses SET revoked=1 WHERE order_id IN (${paid})`,
    id,
    booking,
  );
  // Reverse the original sale split, preserving the full buyer refund liability.
  for (const [account, delta, member] of [
    ["escrow", "-t.amount", "t.member"],
    ["platform", "t.amount-b.amount", "NULL"],
    ["refunds", "b.amount", "NULL"],
  ]) {
    await run(
      `INSERT INTO ak_postings(event,account,member,order_id,delta,created)
    SELECT 'void:'||b.id,$3,${member},b.id,${delta},$4 FROM ak_bookings b
    JOIN ak_transfers t ON t.order_id=b.id AND t.role='creator' WHERE b.id IN (${paid})`,
      id,
      booking,
      account,
      now,
    );
  }
  // Each paid ticket order already has a private random UUID for its license.
  // Reuse that UUID as the stable refund reference across worker retries.
  await run(
    `UPDATE ak_bookings SET state='refunding',refund_id=(SELECT id FROM ak_licenses WHERE order_id=ak_bookings.id) WHERE id IN (${paid})`,
    id,
    booking,
  );
  await run(
    "UPDATE ak_bookings SET state='cancelled' WHERE event_id=$1 AND ($2='' OR id=$2) AND state IN ('pending','confirmed')",
    id,
    booking,
  );
  await run(
    "INSERT INTO ak_ticket_mail(booking,kind) SELECT id,state FROM ak_bookings WHERE event_id=$1 AND ($2='' OR id=$2) AND state IN ('refunding','cancelled') ON CONFLICT DO NOTHING",
    id,
    booking,
  );
}
