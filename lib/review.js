import { can } from "./permissions";
import { query, transaction } from "./db";
import { paymentMode, requireValue as check } from "./ak-config";
import { masked } from "./uganda";

export async function reviewQueue() {
  const wallets = await query(
    "SELECT handle,display_name,phone,registration,suspended,verified FROM ak_wallets ORDER BY created DESC",
  );
  const cases = await query(
    "SELECT d.order_id,d.reason,w.handle,p.title FROM ak_disputes d JOIN ak_orders o ON o.id=d.order_id JOIN ak_wallets w ON w.member=o.owner JOIN products p ON p.id=o.product WHERE d.status='open' ORDER BY d.created",
  );
  const refunds = await query(
    "SELECT b.id,b.refund_id,b.amount,b.mode,e.title,(SELECT network FROM ak_orders WHERE id=b.id) AS network FROM ak_bookings b JOIN ak_events e ON e.id=b.event_id WHERE b.state='review' ORDER BY b.attempted LIMIT 100",
  );
  return {
    refunds,
    wallets: wallets.map((w) => ({ ...w, phone: masked(w.phone) })),
    cases,
  };
}

export async function review(user, { action, subject, reason }) {
  check(can(user, "payments"), "Reviewer access required.", 403);
  check(
    typeof reason === "string" && reason.trim() && reason.length <= 500,
    "Include a short review note.",
  );
  await transaction(async (run) => {
    if (action === "retryRefund") {
      // Only a terminal failure can be retried with a new reference. A
      // timeout always keeps the original one. Reject stale review screens.
      const changed = await run(
        `UPDATE ak_bookings SET state='refunding',refund_id=$1,attempted=0
        WHERE refund_id=$2 AND state='review' AND mode=$3 AND buyer<>$4 AND id NOT IN (SELECT id FROM ak_orders WHERE network='kacyber')
        AND event_id IN (SELECT id FROM ak_events WHERE owner<>$4) RETURNING id`,
        crypto.randomUUID(),
        subject,
        paymentMode(),
        user.id,
      );
      check(changed.length, "Refund unavailable or conflict of interest.", 409);
      reason = "Booking " + changed[0].id + " · " + reason;
    } else if (["verify", "unverify", "suspend", "restore"].includes(action)) {
      const column = ["verify", "unverify"].includes(action)
        ? "verified"
        : "suspended";
      const rows = await run(
        `UPDATE ak_wallets SET ${column}=$1 WHERE handle=$2 AND member<>$3 RETURNING member`,
        ["verify", "suspend"].includes(action) ? 1 : 0,
        subject,
        user.id,
      );
      check(rows.length, "Another reviewer must review this wallet.", 403);
    } else {
      check(["dismiss", "uphold"].includes(action), "Unknown action.");
      const changed = await run(
        "UPDATE ak_disputes SET status=$1 WHERE order_id=$2 AND status='open' AND order_id IN (SELECT id FROM ak_orders WHERE owner<>$3 AND (buyer IS NULL OR buyer<>$3)) RETURNING order_id",
        action === "dismiss" ? "dismissed" : "upheld",
        subject,
        user.id,
      );
      check(changed.length, "Case unavailable or conflict of interest.", 409);
      if (action === "uphold") {
        await run(
          "UPDATE products SET published=0 WHERE id IN (SELECT product FROM ak_orders WHERE id=$1)",
          subject,
        );
        await run(
          "UPDATE ak_licenses SET revoked=1 WHERE order_id IN (SELECT id FROM ak_orders WHERE id=$1 OR parent=$1)",
          subject,
        );
      }
    }
    await run(
      "INSERT INTO ak_reviews VALUES($1,$2,$3,$4,$5,$6)",
      crypto.randomUUID(),
      user.id,
      action,
      subject,
      reason.trim(),
      Date.now(),
    );
  });
  return { ok: true };
}

export async function importStatements(entries) {
  check(
    Array.isArray(entries) && entries.length > 0 && entries.length <= 500,
    "Provide 1–500 normalized UGX transactions.",
  );
  await transaction(async (run) => {
    for (const row of entries) {
      check(
        row &&
          ["deposit", "payout", "refund"].includes(row.kind) &&
          row.currency === "UGX" &&
          /^[a-f0-9-]{36}$/.test(row.reference) &&
          Number.isSafeInteger(row.amount) &&
          row.amount > 0,
        "Invalid settlement entry.",
      );
      const [saved] = await run(
        "INSERT INTO ak_statements VALUES($1,$2,$3,$4) ON CONFLICT(reference) DO UPDATE SET recorded=ak_statements.recorded RETURNING kind,amount",
        row.reference,
        row.kind,
        row.amount,
        Date.now(),
      );
      check(
        saved.kind === row.kind && saved.amount === row.amount,
        "Conflicting settlement reference.",
        409,
      );
    }
  });
}
