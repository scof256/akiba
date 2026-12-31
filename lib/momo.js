import { productSellerSql, sellerWalletSql } from "./seller-policy";
import { emailSale } from "./sale-alerts";
import { settlePromotion } from "./promotions";
import { settleEvent } from "./event-bookings";
import { eventJobs } from "./event-jobs";
import { provider, gateway, start, status, post } from "./momo-gateway";
import { randomUUID, randomInt, createHmac } from "node:crypto";
import { hostedStatus, openSession } from "./kacyber";
import {
  hostedCheckout,
  collectionMethods,
  paymentMode,
  requireValue as check,
} from "./ak-config";
import {
  checkoutChoices,
  collectionError,
  phoneNumber,
  networks,
  split,
  depositFor,
} from "./uganda";
import { query, transaction, digest } from "./db";

const day = 86400000;
const proof = (member, phone, code) =>
  createHmac("sha256", process.env.WORKOS_COOKIE_PASSWORD)
    .update([member, phone, code].join("|"))
    .digest("hex");
export async function walletAction(member, body) {
  const phone = phoneNumber(body.phone);
  const network = body.network;
  check(
    phone && Object.hasOwn(networks, network),
    "Enter a Ugandan mobile number and network.",
  );
  check(
    !(
      await query(
        "SELECT 1 FROM ak_wallets WHERE member=$1 OR phone=$2",
        member,
        phone,
      )
    ).length,
    "This account or wallet is already linked.",
    409,
  );
  const [vendor] = await query(
    "SELECT wallet_phone FROM ak_vendor_applications WHERE member=$1 AND state IN ('pending','approved')",
    member,
  );
  check(
    !vendor?.wallet_phone || vendor.wallet_phone === phone,
    "Use the Mobile Money number on your vendor application.",
    403,
  );
  if (body.action === "request") {
    check(
      paymentMode() !== "disabled",
      "Mobile Money is not configured yet.",
      503,
    );
    const now = Date.now(),
      code = String(randomInt(100000, 1000000));
    await transaction(async (run) => {
      await run(
        "DELETE FROM ak_challenges WHERE (member=$1 OR phone=$2) AND created<$3",
        member,
        phone,
        now - 60000,
      );
      const inserted = await run(
        "INSERT INTO ak_challenges VALUES($1,$2,$3,$4,0,$5) ON CONFLICT DO NOTHING RETURNING member",
        member,
        phone,
        network,
        proof(member, phone, code),
        now,
      );
      check(
        inserted.length,
        "Wait a minute before requesting another code.",
        429,
      );
    });
    if (paymentMode() === "local") return { testCode: code };
    check(
      process.env.AT_USERNAME && process.env.AT_API_KEY,
      "Wallet SMS verification is unavailable.",
      503,
    );
    if (!hostedCheckout()) {
      const predicted = await gateway("predict-provider", {
        phoneNumber: phone,
      });
      check(
        predicted.country === "UGA" && predicted.provider === provider(network),
        "Check the network for this number.",
      );
    }
    const sent = await fetch(
      "https://api.africastalking.com/version1/messaging",
      {
        method: "POST",
        signal: AbortSignal.timeout(9000),
        headers: { apiKey: process.env.AT_API_KEY, Accept: "application/json" },
        body: new URLSearchParams({
          username: process.env.AT_USERNAME,
          to: "+" + phone,
          message:
            "AKIBA wallet code " +
            code +
            ". Valid for 5 minutes. Do not share it.",
        }),
      },
    );
    check(
      sent.ok &&
        (await sent.json()).SMSMessageData?.Recipients?.[0]?.status ===
          "Success",
      "Unable to send an SMS. Try again later.",
      502,
    );
    return { sent: true };
  }
  check(body.action === "verify", "Unknown wallet action.");
  const handle = String(body.handle || "")
    .toLowerCase()
    .trim();
  const name = String(body.name || "")
    .trim()
    .slice(0, 90);
  check(
    /^[a-z][a-z0-9_]{2,23}$/.test(handle) && handle !== "discover" && name,
    "Enter your name and a 3–24 character handle using letters, digits and underscores.",
  );
  const [attempt] = await query(
    "UPDATE ak_challenges SET attempts=attempts+1 WHERE member=$1 AND phone=$2 AND network=$3 AND created>$4 AND attempts<5 RETURNING proof",
    member,
    phone,
    network,
    Date.now() - 300000,
  );
  check(
    attempt && attempt.proof === proof(member, phone, body.code),
    "The code is invalid or expired.",
    403,
  );
  await transaction(async (run) => {
    check(
      (
        await run(
          "DELETE FROM ak_challenges WHERE member=$1 AND proof=$2 RETURNING member",
          member,
          attempt.proof,
        )
      ).length,
      "Code already used.",
      409,
    );
    const inserted = await run(
      "INSERT INTO ak_wallets(member,handle,phone,network,display_name,registration,created) VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING RETURNING member",
      member,
      handle,
      phone,
      network,
      name,
      String(body.registration || "")
        .trim()
        .slice(0, 80),
      Date.now(),
    );
    check(inserted.length, "Handle or wallet already in use.", 409);
  });
  return { linked: true };
}

export async function createOrder({ user, browser, body, cart }) {
  const mode = paymentMode();
  check(
    mode !== "disabled",
    "Mobile Money is unavailable. No charge has been made.",
    503,
  );
  const phone = phoneNumber(body.phone),
    network = hostedCheckout() ? "kacyber" : body.network;
  const name = String(body.name || "")
    .trim()
    .slice(0, 80);
  check(
    phone &&
      (hostedCheckout() || Object.hasOwn(networks, network)) &&
      (name || body.parent),
    hostedCheckout()
      ? "Enter your name and a Ugandan mobile number."
      : "Enter your name, phone number and network.",
  );
  check(
    typeof body.requestKey === "string" &&
      /^[\da-f-]{36}$/.test(body.requestKey),
    "Missing checkout reference.",
  );
  const method = body.method ?? "hosted";
  check(
    method === "hosted" ||
      (hostedCheckout() &&
        checkoutChoices(collectionMethods()).includes(method)),
    "Choose an available payment method.",
  );
  // Keep an owner retry on the same order even if a first visit lost its device cookie.
  const scope = user && body.confirmOwnPurchase ? "owner:" + user.id : browser;
  const key = digest(scope + ":" + body.requestKey);
  const [existing] = await query(
    "SELECT id,product,tier,parent,stage,phone,buyer_name,amount,(SELECT setting FROM ak_runtime WHERE name='collection:'||ak_orders.id) AS method FROM ak_orders WHERE request_key=$1",
    key,
  );
  if (existing) {
    if (hostedCheckout())
      check(
        existing.phone === phone &&
          existing.amount === body.amount &&
          (existing.method || "hosted") === method &&
          (body.parent || existing.buyer_name === name) &&
          (body.parent
            ? existing.parent === body.parent
            : existing.product === body.product &&
              existing.tier === body.tier &&
              existing.stage === (body.deposit ? "deposit" : "full")),
        "This payment reference belongs to a different checkout. Reload your order.",
        409,
      );
    return { id: existing.id };
  }
  let order;
  if (body.parent) {
    const [deposit] = await query(
      `SELECT o.* FROM ak_orders o JOIN ak_licenses l ON l.order_id=o.id WHERE o.id=$1 AND ((o.browser=$2 AND o.buyer IS NULL) OR o.buyer=$3) AND NOT EXISTS(SELECT 1 FROM ak_disputes WHERE order_id=o.id AND status<>'dismissed') AND o.owner IN (${productSellerSql(hostedCheckout())}) AND o.stage='deposit' AND l.revoked=0 AND o.status='paid' AND o.mode=$4`,
      String(body.parent),
      browser,
      user?.id || null,
      mode,
    );
    check(
      deposit &&
        deposit.phone === phone &&
        (hostedCheckout() || deposit.network === network),
      "Use the original wallet and device for this balance.",
      403,
    );
    const [prior] = await query(
      "SELECT id FROM ak_orders WHERE parent=$1 AND status<>'failed'",
      deposit.id,
    );
    if (prior) return prior;
    order = {
      ...deposit,
      parent: deposit.id,
      stage: "balance",
      amount: deposit.total - deposit.amount,
    };
  } else {
    const [tier] = await query(
      `SELECT t.*,p.owner,a.installments,w.phone FROM ak_tiers t JOIN products p ON p.id=t.product JOIN ak_listings a ON a.product=p.id LEFT JOIN ak_wallets w ON w.member=p.owner WHERE t.product=$1 AND t.tier=$2 AND p.published=1 AND p.owner IN (${productSellerSql(hostedCheckout())}) AND NOT EXISTS (SELECT 1 FROM ak_runtime WHERE name='hold:products:'||p.id) AND EXISTS(SELECT 1 FROM details d JOIN active_categories c ON c.path=d.category WHERE d.product=p.id)`,
      String(body.product),
      String(body.tier),
    );
    check(tier, "This purchase is unavailable.");
    const ownProduct = tier.owner === user?.id;
    check(ownProduct || phone !== tier.phone, "This purchase is unavailable.");
    const [ref] = await query(
      "SELECT member,phone FROM ak_wallets WHERE handle=$1 AND suspended=0 AND NOT EXISTS(SELECT 1 FROM ak_runtime WHERE name=$2)",
      String(body.ref || "").toLowerCase(),
      "referral-off:" + tier.product,
    );
    const affiliate =
      !ownProduct &&
      ref &&
      ref.member !== tier.owner &&
      ref.member !== user?.id &&
      ref.phone !== phone
        ? ref.member
        : null;
    const deposit = !!body.deposit;
    check(
      !deposit || (tier.installments && tier.tier === "Premium"),
      "Installments are only offered on eligible Premium plans.",
    );
    order = {
      ...tier,
      total: tier.amount,
      amount: deposit ? depositFor(tier.amount) : tier.amount,
      stage: deposit ? "deposit" : "full",
      parent: null,
      affiliate,
    };
  }
  // The signed-in identity determines ownership, including for installment balances.
  if (order.owner === user?.id) {
    check(
      body.confirmOwnPurchase === mode,
      "Confirm that you are buying your own product.",
    );
  } else {
    check(
      !body.confirmOwnPurchase,
      "Your account changed. Reload before paying.",
      409,
    );
  }
  const id = randomUUID(),
    now = Date.now();
  check(
    body.amount === order.amount,
    "The price changed. Reload and confirm the current price.",
    409,
  );
  const issue = collectionError(
    method,
    phone,
    order.amount,
    order.buyer_name || name,
  );
  check(!issue, issue);
  const inserted = await transaction(async (run) => {
    const [recent] = await run(
      "SELECT count(*) AS n FROM ak_orders WHERE (browser=$1 OR phone=$2) AND created>$3",
      browser,
      phone,
      now - 60000,
    );
    check(
      Number(recent.n) < 5,
      "Wait a minute before starting another payment.",
      429,
    );
    const created = await run(
      "INSERT INTO ak_orders(id,owner,product,buyer,browser,buyer_name,phone,network,affiliate,tier,asset,stage,parent,total,amount,mode,status,created,request_key) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,'pending',$17,$18) ON CONFLICT DO NOTHING RETURNING id",
      id,
      order.owner,
      order.product,
      order.buyer || user?.id || null,
      browser,
      order.buyer_name || name,
      phone,
      network,
      order.affiliate,
      order.tier,
      order.asset,
      order.stage,
      order.parent,
      order.total,
      order.amount,
      mode,
      now,
      key,
    );
    // Persist the rail in the same transaction. Retrying an order must never
    // open a second collection via a different API, even after a timeout.
    if (created.length && method !== "hosted")
      await run(
        "INSERT INTO ak_runtime(name,setting) VALUES($1,$2)",
        "collection:" + id,
        method,
      );
    // Keep the cart intact until confirmed settlement, including on redirects.
    if (created.length && cart && !order.parent && mode !== "sandbox")
      await run(
        "INSERT INTO ak_runtime(name,setting) SELECT $1,cart_id FROM cart WHERE cart_id=$2 AND product=$3 AND variant=$4",
        "cart-order:" + id,
        cart,
        order.product,
        order.tier,
      );
    return created;
  });
  if (!inserted.length) {
    const [prior] = await query(
      "SELECT id FROM ak_orders WHERE request_key=$1 OR (parent=$2 AND status<>'failed' AND ((browser=$3 AND buyer IS NULL) OR buyer=$4))",
      key,
      order.parent,
      browser,
      user?.id || null,
    );
    check(prior, "Payment already in progress.", 409);
    return prior;
  }
  if (hostedCheckout()) return { id };
  // A timeout is ambiguous. Retain the same reference for provider lookup.
  const response = await start({
    id,
    phone,
    network,
    amount: order.amount,
  }).catch((error) => (error.rejected ? "REJECTED" : "UNKNOWN"));
  if (response === "REJECTED") await finishOrder({ id }, "FAILED");
  return { id };
}

async function settle(order) {
  return transaction(async (run) => {
    const now = Date.now();
    // Only independent sales advance the first-three-sales payout hold.
    await run("UPDATE members SET id=id WHERE id=$1", order.owner);
    const [wallet] = await run(
      "SELECT * FROM ak_wallets WHERE member=$1",
      order.owner,
    );
    const [count] = await run(
      "SELECT count(*) AS n FROM ak_orders o JOIN ak_licenses l ON l.order_id=o.id WHERE o.owner=$1 AND (o.buyer IS NULL OR o.buyer<>o.owner) AND o.status='paid' AND o.mode=$2 AND o.stage NOT IN ('deposit','event') AND l.revoked=0 AND NOT EXISTS(SELECT 1 FROM ak_disputes WHERE order_id=coalesce(o.parent,o.id) AND status<>'dismissed')",
      order.owner,
      order.mode,
    );
    const changed = await run(
      "UPDATE ak_orders SET status='paid',paid=$1 WHERE id=$2 AND status='pending' RETURNING id",
      now,
      order.id,
    );
    if (!changed.length) return;
    check(wallet || order.network === "kacyber", "Seller wallet missing.", 409);
    const held =
      !wallet ||
      !!wallet.suspended ||
      (!wallet.verified && Number(count.n) < 3);
    const { creator, platform, affiliate } = split(
      order.amount,
      !!order.affiliate,
    );
    const legs = [
      ["collections", -order.amount],
      ["platform", platform],
      [held ? "escrow" : "creator", creator, order.owner],
    ];
    const queue = async (w, role, amount, hold) =>
      run(
        "INSERT INTO ak_transfers VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)",
        randomUUID(),
        order.id,
        w.member,
        role,
        amount,
        w.phone,
        w.network,
        hold ? "held" : "queued",
        hold ? now + day : now,
        now,
      );
    await queue(
      wallet || { member: order.owner, phone: "", network: "" },
      "creator",
      creator,
      held,
    );
    if (affiliate) {
      const [promoter] = await run(
        "SELECT * FROM ak_wallets WHERE member=$1",
        order.affiliate,
      );
      legs.push(["affiliate", affiliate, promoter.member]);
      await queue(promoter, "affiliate", affiliate, false);
    }
    await post(run, "sale:" + order.id, order.id, legs);
    await run(
      "INSERT INTO ak_licenses(id,order_id,issued) VALUES($1,$2,$3)",
      randomUUID(),
      order.id,
      now,
    );
    const [basket] = await run(
      "DELETE FROM ak_runtime WHERE name=$1 RETURNING setting",
      "cart-order:" + order.id,
    );
    if (basket)
      await run(
        "DELETE FROM cart WHERE cart_id=$1 AND product=$2 AND variant=$3",
        basket.setting,
        order.product,
        order.tier,
      );
    return true;
  });
}

async function transfer(row) {
  const now = Date.now();
  if (row.status === "held") {
    await transaction(async (run) => {
      const changed = await run(
        "UPDATE ak_transfers SET status='queued',updated=$1 WHERE id=$2 AND status='held' AND due<=$1 RETURNING id",
        now,
        row.id,
      );
      if (changed.length)
        await post(run, "release:" + row.id, row.order_id, [
          ["escrow", -row.amount, row.member],
          ["creator", row.amount, row.member],
        ]);
    });
  }
  const claimed = await query(
    `UPDATE ak_transfers SET status='processing',updated=$1 WHERE id=$2 AND EXISTS(SELECT 1 FROM ak_wallets w WHERE w.member=ak_transfers.member AND w.phone=ak_transfers.phone AND ((ak_transfers.role='affiliate' AND w.suspended=0) OR ${sellerWalletSql})) AND order_id IN (SELECT o.id FROM ak_orders o JOIN ak_licenses l ON l.order_id=o.id WHERE l.revoked=0 AND NOT EXISTS(SELECT 1 FROM ak_disputes WHERE order_id=coalesce(o.parent,o.id) AND status<>'dismissed')) AND (status='queued' OR (status='processing' AND updated<$3)) RETURNING id`,
    now,
    row.id,
    now - 30000,
  );
  if (!claimed.length) return;
  // Every retry uses the original provider UUID, including after a lost response.
  let outcome =
    row.status === "processing" ? await status(row, true) : "MISSING";
  if (outcome === "MISSING") {
    const result = await start(row, true);
    outcome = result === "REJECTED" ? "FAILED" : await status(row, true);
  }
  if (!["FAILED", "COMPLETED"].includes(outcome)) return;
  await transaction(async (run) => {
    const updated = await run(
      "UPDATE ak_transfers SET status=$1,updated=$2 WHERE id=$3 AND status='processing' RETURNING id",
      outcome === "COMPLETED" ? "paid" : "failed",
      Date.now(),
      row.id,
    );
    if (updated.length && outcome === "COMPLETED")
      await post(run, "payout:" + row.id, row.order_id, [
        [row.role, -row.amount, row.member],
        ["collections", row.amount],
      ]);
  });
}
// Release to the manual payout queue only. The gateway never receives a
// transfer request. Resolve the destination from the verified wallet at release.
async function releaseHosted(mode, orderId) {
  await transaction(async (run) => {
    const now = Date.now();
    const due = await run(
      `SELECT t.id,t.order_id,t.member,t.amount,w.phone,w.network
      FROM ak_transfers t JOIN ak_orders o ON o.id=t.order_id
      JOIN ak_wallets w ON w.member=t.member JOIN ak_licenses l ON l.order_id=o.id
      WHERE t.status='held' AND t.role='creator' AND t.due<=$1
      AND o.stage IN ('full','deposit','balance') AND o.mode=$2 AND o.network='kacyber'
      AND o.status='paid' AND o.owner=t.member AND (t.phone='' OR t.phone=w.phone)
      AND ${sellerWalletSql} AND l.revoked=0 AND ($3='' OR o.id=$3)
      AND NOT EXISTS(SELECT 1 FROM ak_disputes WHERE order_id=coalesce(o.parent,o.id) AND status<>'dismissed')
      ORDER BY t.due LIMIT 25`,
      now,
      mode,
      orderId || "",
    );
    for (const t of due) {
      const changed = await run(
        "UPDATE ak_transfers SET phone=$1,network=$2,status='queued',updated=$3 WHERE id=$4 AND status='held' RETURNING id",
        t.phone,
        t.network,
        now,
        t.id,
      );
      if (changed.length)
        await post(run, "release:" + t.id, t.order_id, [
          ["escrow", -t.amount, t.member],
          ["creator", t.amount, t.member],
        ]);
    }
  });
}
export async function payouts(orderId = null) {
  const mode = paymentMode();
  if (hostedCheckout() && !orderId) await releaseHosted(mode, null);
  if (
    mode === "disabled" ||
    (mode === "live" && process.env.AKIBA_LIVE_PAYOUTS !== "1")
  )
    return;
  const rows = await query(
    `SELECT t.* FROM ak_transfers t JOIN ak_orders o ON o.id=t.order_id JOIN ak_wallets w ON w.member=t.member JOIN ak_licenses l ON l.order_id=o.id WHERE o.mode=$1 AND o.network<>'kacyber' AND t.due<=$2 AND t.status IN ('queued','held','processing') AND w.phone=t.phone AND ((t.role='affiliate' AND w.suspended=0) OR ${sellerWalletSql}) AND l.revoked=0 AND NOT EXISTS(SELECT 1 FROM ak_disputes WHERE order_id=coalesce(o.parent,o.id) AND status<>'dismissed') AND ($3='' OR t.order_id=$3) ORDER BY t.updated LIMIT 12`,
    mode,
    Date.now(),
    orderId || "",
  );
  const results = await Promise.allSettled(rows.map(transfer));
  return results.filter((x) => x.status === "rejected").length;
}
export async function refreshOrder(row, simulation, signedMobileOutcome) {
  if (
    row.status !== "pending" ||
    row.mode !== paymentMode() ||
    row.mode === "disabled"
  )
    return;
  const outcome =
    row.network === "kacyber"
      ? (signedMobileOutcome ?? (await hostedStatus(row)))
      : row.mode === "local"
        ? simulation
        : await status(row);
  await finishOrder(row, outcome);
}

async function finishOrder(row, outcome) {
  if (
    row.network === "kacyber" &&
    row.mode === "sandbox" &&
    outcome === "COMPLETED"
  ) {
    // Test receipts never become commercial sales or grant access.
    if (["promotion", "event"].includes(row.stage)) outcome = "FAILED";
    else {
      await query(
        "INSERT INTO ak_runtime(name,setting) VALUES($1,'test_completed') ON CONFLICT DO NOTHING",
        "sandbox-result:" + row.id,
      );
      return;
    }
  }
  if (row.stage === "promotion") return settlePromotion(row, outcome);
  if (row.stage === "event") return settleEvent(row, outcome);
  if (outcome === "COMPLETED") {
    const created = await settle(row);
    await Promise.all([
      payouts(row.id),
      created && row.mode === "live" && emailSale("UGX", row.id),
    ]);
  } else if (outcome === "FAILED") {
    await transaction(async (run) => {
      await run(
        "UPDATE ak_orders SET status='failed' WHERE id=$1 AND status='pending'",
        row.id,
      );
      await run("DELETE FROM ak_runtime WHERE name=$1", "cart-order:" + row.id);
    });
  }
}
// Keep provider calls outside SQL transactions. Only return a hosted URL
// for an order belonging to this buyer, including on idempotent retries.
export async function withCheckout(
  result,
  user,
  browser,
  amount,
  requestedMethod,
) {
  if (
    !hostedCheckout() ||
    !amount ||
    (result.status && result.status !== "pending")
  )
    return result;
  const [row] = await query(
    "SELECT o.*,(SELECT setting FROM ak_runtime WHERE name='collection:'||o.id) AS collection_method,(SELECT setting FROM ak_runtime WHERE name='sandbox-result:'||o.id) AS test_result,b.expires,b.state AS booking_state FROM ak_orders o LEFT JOIN ak_bookings b ON b.id=o.id WHERE o.id=$1 AND (o.buyer=$2 OR (o.buyer IS NULL AND o.browser=$3))",
    result.id,
    user?.id || null,
    browser || "",
  );
  check(
    row && row.amount === amount && row.mode === paymentMode(),
    "Checkout has changed. Check your order.",
    409,
  );
  if (row.network !== "kacyber" || row.status !== "pending") return result;
  if (requestedMethod !== undefined)
    check(
      (row.collection_method || "hosted") === requestedMethod,
      "Resume the original payment from your vault.",
      409,
    );
  if (row.test_result) return { ...result, status: row.test_result };
  if (row.stage === "event")
    check(
      row.booking_state === "pending" && Number(row.expires) > Date.now(),
      "Ticket hold expired.",
      409,
    );
  try {
    if (!["event", "promotion"].includes(row.stage)) {
      const [eligible] = await query(
        `SELECT 1 FROM products p WHERE p.id=$1 AND p.owner=$2 AND p.published=1 AND p.owner IN (${productSellerSql(true)}) AND NOT EXISTS(SELECT 1 FROM ak_runtime WHERE name='hold:products:'||p.id)`,
        row.product,
        row.owner,
      );
      check(eligible, "This listing is unavailable.", 409);
    }
    return {
      ...result,
      ...(row.collection_method ? { method: row.collection_method } : {}),
      url: await openSession(row),
    };
  } catch (error) {
    if (error.rejected) await finishOrder(row, "FAILED");
    throw error;
  }
}

export async function reconcile() {
  const pending = await query(
    "SELECT * FROM ak_orders WHERE status='pending' AND mode=$1 AND NOT EXISTS(SELECT 1 FROM ak_runtime WHERE name='sandbox-result:'||ak_orders.id) ORDER BY checked,created LIMIT 15",
    paymentMode(),
  );
  const checks = await Promise.allSettled(
    pending.map(async (row) => {
      await query(
        "UPDATE ak_orders SET checked=$1 WHERE id=$2",
        Date.now(),
        row.id,
      );
      await refreshOrder(row);
    }),
  );
  const ticketErrors = await eventJobs();
  const payoutErrors = (await payouts()) || 0;
  const imbalances = await query(
    "SELECT event FROM ak_postings GROUP BY event HAVING SUM(delta)<>0",
  );
  const totals = await query(
    "SELECT o.mode,p.account,SUM(p.delta) AS amount FROM ak_postings p JOIN ak_orders o ON p.order_id=o.id GROUP BY o.mode,p.account",
  );
  // Compare provider references in the imported cumulative UGX settlement feed.
  const differences = await query(`WITH local_entries AS (
    SELECT id AS reference,'deposit' AS kind,amount FROM ak_orders WHERE status='paid'
    UNION ALL SELECT id,'payout',amount FROM ak_transfers WHERE status='paid'
    UNION ALL SELECT refund_id,'refund',amount FROM ak_bookings WHERE state='refunded'
  ) SELECT x.reference,x.kind,x.amount AS internal,s.amount AS external FROM local_entries x
    LEFT JOIN ak_statements s ON x.reference=s.reference
    WHERE s.reference IS NULL OR x.amount<>s.amount OR s.kind<>x.kind
    UNION ALL SELECT s.reference,s.kind,NULL,s.amount FROM ak_statements s
    LEFT JOIN local_entries x ON x.reference=s.reference WHERE x.reference IS NULL LIMIT 100`);
  return {
    imbalances,
    totals,
    differences,
    unavailable:
      ticketErrors +
      payoutErrors +
      checks.filter((r) => r.status === "rejected").length,
  };
}

// Recover checkouts even if the browser closes before the callback. Prioritize
// live holds. Older unresolved deposits also get checked by daily reconciliation.
export async function ticketSweep() {
  const mode = paymentMode();
  const now = Date.now();
  const pending = ["live", "sandbox"].includes(mode)
    ? await query(
        `
   SELECT o.* FROM ak_orders o JOIN ak_bookings b ON b.id=o.id
   WHERE o.stage='event' AND o.status='pending' AND o.mode=$1
   AND o.created>$2 AND o.checked<$3
   ORDER BY CASE WHEN b.expires>$4 AND b.state='pending' THEN 0 ELSE 1 END,o.checked,o.created LIMIT 24`,
        mode,
        now - day,
        now - 20000,
        now,
      )
    : [];
  const [checks, errors, payoutErrors] = await Promise.all([
    Promise.allSettled(pending.map((row) => pollTicket(row))),
    eventJobs(),
    payouts(),
  ]);
  const [backlog] = await query(`SELECT
  (SELECT count(*) FROM ak_bookings WHERE state='refunding') AS refunds,
  (SELECT count(*) FROM ak_bookings WHERE state='review') AS review,
  (SELECT count(*) FROM ak_ticket_mail m JOIN ak_bookings b ON b.id=m.booking WHERE b.state=m.kind AND b.mode IN ('live','free') AND m.sent IS NULL) AS emails`);
  return {
    checked: pending.length,
    errors:
      errors +
      (payoutErrors || 0) +
      checks.filter((x) => x.status === "rejected").length,
    backlog,
  };
}

export async function pollTicket(row) {
  if (row.status !== "pending" || row.mode === "local") return;
  const now = Date.now();
  const claimed = await query(
    "UPDATE ak_orders SET checked=$1 WHERE id=$2 AND status='pending' AND checked<$3 RETURNING id",
    now,
    row.id,
    now - 2500,
  );
  if (claimed.length) await refreshOrder(row);
}
