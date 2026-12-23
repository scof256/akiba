import { randomUUID } from "node:crypto";
import { transaction, query } from "./db";
import { requireValue as check, paymentMode } from "./ak-config";
import { canReview } from "./review";
import { week } from "./commerce.mjs";
import { phoneNumber } from "./uganda";

// Dollar amounts are always integer cents. Sales, reversals and reservations are
// the source of truth, so neither worker retries nor page refreshes mint credit.
export async function balance(member, run = query) {
  const mode = paymentMode(),
    now = Date.now();
  const [row] = await run(
    `WITH credits AS (
 SELECT CAST(round(100.0*t.amount/s.rate) AS bigint) AS cents,t.due AS due
 FROM ak_transfers t JOIN ak_orders o ON t.order_id=o.id
 JOIN ak_sale_terms s ON s.order_id=o.id JOIN ak_licenses l ON l.order_id=o.id
 WHERE t.member=$1 AND o.mode=$2 AND o.status='paid' AND t.status IN ('held','queued')
 AND l.revoked=0 AND NOT EXISTS(SELECT 1 FROM ak_disputes d WHERE d.order_id=coalesce(o.parent,o.id) AND d.status<>'dismissed')
 AND NOT EXISTS(SELECT 1 FROM ak_pesapal x WHERE x.id=o.id AND x.state='reversed')
 UNION ALL
 SELECT r.amount-r.fee,r.created+$3 FROM receipts r JOIN products p ON p.id=r.product
 JOIN ak_pesapal x ON r.payment='pesapal:'||x.tracking AND x.currency='USD'
 WHERE p.owner=$1 AND r.state='paid' AND x.mode=$2 AND x.state<>'reversed'
 )
 SELECT coalesce(sum(CASE WHEN due>$4 THEN cents ELSE 0 END),0) AS pending_usd,
 coalesce(sum(CASE WHEN due<=$4 THEN cents ELSE 0 END),0)-
 (SELECT coalesce(sum(cents),0) FROM ak_withdrawals WHERE member=$1 AND mode=$2 AND state<>'rejected') AS available_usd FROM credits`,
    member,
    mode,
    week,
    now,
  );
  return {
    pending_usd: Number(row.pending_usd),
    available_usd: Number(row.available_usd),
  };
}
export async function earnings(user) {
  const mode = paymentMode(),
    admin = canReview(user);
  const [kyc] = await query(
    "SELECT kyc,kacita FROM ak_trust WHERE member=$1",
    user.id,
  );
  const history = await query(
    "SELECT method,cents,state,created FROM ak_withdrawals WHERE member=$1 AND mode=$2 ORDER BY created DESC LIMIT 30",
    user.id,
    mode,
  );
  const identities = admin
    ? await query(
        "SELECT t.member,t.evidence,t.kyc,t.kacita,t.updated,m.email FROM ak_trust t JOIN members m ON m.id=t.member WHERE t.member<>$1 ORDER BY CASE WHEN kyc='pending' THEN 0 ELSE 1 END,updated DESC",
        user.id,
      )
    : [];
  const queue = admin
    ? await query(
        "SELECT w.id,w.method,w.destination,w.cents,w.state,m.email,t.kyc FROM ak_withdrawals w JOIN members m ON m.id=w.member JOIN ak_trust t ON t.member=w.member WHERE w.mode=$1 AND w.member<>$2 AND w.state IN ('pending','approved') ORDER BY w.created",
        mode,
        user.id,
      )
    : [];
  return {
    mode,
    admin,
    kyc: kyc || null,
    history,
    identities,
    queue,
    ...(await balance(user.id)),
  };
}
export async function trustAction(user, b) {
  check(user, "Log in first.", 401);
  const mode = paymentMode(),
    now = Date.now(),
    id = String(b.id || "");
  return transaction(async (run) => {
    if (b.action === "submit") {
      const evidence = String(b.evidence || "").trim();
      check(
        /^[a-zA-Z0-9_.:/ -]{4,100}$/.test(evidence),
        "Supply your identity review reference.",
      );
      const saved = await run(
        "INSERT INTO ak_trust(member,evidence,updated) VALUES($1,$2,$3) ON CONFLICT(member) DO UPDATE SET evidence=$2,updated=$3,kyc='pending',kacita=0,reviewer=NULL WHERE ak_trust.kyc='rejected' RETURNING member",
        user.id,
        evidence,
        now,
      );
      check(saved.length, "Identity already submitted.", 409);
      return { ok: true };
    }
    if (b.action === "withdraw") {
      const cents = Math.round(Number(b.amount) * 100),
        method = b.method;
      check(
        ["bank", "momo"].includes(method) &&
          /^\d+(\.\d{1,2})?$/.test(b.amount) &&
          Number.isSafeInteger(cents) &&
          cents >= (method === "bank" ? 5000 : 1000) &&
          cents <= 2147483647,
        "Minimum $10 for MoMo or $50 for bank.",
      );
      const destination =
        method === "momo"
          ? phoneNumber(b.destination)
          : String(b.destination || "").trim();
      check(
        destination && /^[a-zA-Z0-9_-]{6,80}$/.test(destination),
        "Enter a Ugandan phone number or verified bank beneficiary reference.",
      );
      check(mode !== "disabled", "Payments are not enabled.", 503);
      check(/^[a-f0-9-]{36}$/.test(id), "Invalid payout reference.");
      // Lock a stable row per seller before computing spendable funds.
      await verified(run, user.id);
      const [existing] = await run(
        "SELECT id FROM ak_withdrawals WHERE member=$1 AND id=$2",
        user.id,
        id,
      );
      if (existing) return { ok: true };
      check(
        (await balance(user.id, run)).available_usd >= cents,
        "Insufficient available balance.",
        409,
      );
      await run(
        "INSERT INTO ak_withdrawals(id,member,mode,cents,method,destination,created,updated) VALUES($1,$2,$3,$4,$5,$6,$7,$7)",
        id,
        user.id,
        mode,
        cents,
        method,
        destination,
        now,
      );
      return { ok: true };
    }
    check(canReview(user), "Reviewer access required.", 403);
    if (b.action === "identity") {
      check(
        id !== user.id && ["verified", "rejected"].includes(b.state),
        "Another reviewer must verify this identity.",
        403,
      );
      const changed = await run(
        "UPDATE ak_trust SET kyc=$1,kacita=$2,reviewer=$3,updated=$4 WHERE member=$5 AND updated=$6 RETURNING member",
        b.state,
        b.state === "verified" && b.kacita === true ? 1 : 0,
        user.id,
        now,
        id,
        Number(b.updated),
      );
      check(changed.length, "Refresh this identity review.", 409);
    } else {
      check(
        ["approved", "paid", "rejected"].includes(b.action),
        "Invalid review.",
      );
      const [row] = await run(
        "SELECT * FROM ak_withdrawals WHERE id=$1 AND member<>$2 AND mode=$3",
        id,
        user.id,
        mode,
      );
      check(row, "Payout not found.", 404);
      if (b.action !== "rejected") {
        await verified(run, row.member);
        check(
          (await balance(row.member, run)).available_usd >= 0,
          "Balance changed. Review disputed purchases.",
          409,
        );
      }
      const ref = b.action === "paid" ? String(b.reference || "").trim() : null;
      if (b.action === "paid")
        check(
          /^[A-Za-z0-9_-]{6,100}$/.test(ref),
          "Enter the provider settlement reference.",
        );
      const changed = await run(
        "UPDATE ak_withdrawals SET state=$1,reviewer=$2,reference=$3,updated=$4 WHERE id=$5 AND state=$6 RETURNING id",
        b.action,
        user.id,
        ref,
        now,
        id,
        b.action === "paid" ? "approved" : "pending",
      );
      check(changed.length, "Request already handled.", 409);
    }
    await run(
      "INSERT INTO ak_reviews VALUES($1,$2,$3,$4,$5,$6)",
      randomUUID(),
      user.id,
      b.action,
      id,
      b.action === "identity"
        ? b.state + (b.kacita ? " KACITA" : "")
        : "Payout review",
      now,
    );
    return { ok: true };
  });
}
async function verified(run, member) {
  const locked = await run(
    "UPDATE ak_trust SET updated=updated WHERE member=$1 AND kyc='verified' AND NOT EXISTS(SELECT 1 FROM ak_wallets WHERE member=$1 AND suspended=1) RETURNING member",
    member,
  );
  check(
    locked.length,
    "Verified identity and an unrestricted account are required.",
    403,
  );
}
