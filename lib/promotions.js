import { randomUUID } from "node:crypto";
import { digest, query, transaction } from "./db";
import { can } from "./permissions";
import { databaseConfigured, databaseUrl } from "./database-config.mjs";
import {
  testCheckout,
  hostedCheckout,
  paymentMode,
  requireValue as check,
} from "./ak-config";
import { phoneNumber, networks } from "./uganda";
import { start, post } from "./momo-gateway";
import { checkMode } from "./vault";
import { stripe, origin } from "./payments";

const intervals = { weekly: "week", monthly: "month", yearly: "year" };
const day = 86400000;
const packageKey = (plan) => "premium-package:" + plan;

export async function packageSettings(user) {
  check(can(user, "catalog"), "Administrator access required.", 403);
  return readPackages();
}

async function readPackages() {
  const rows = await query(
    "SELECT name, setting FROM ak_runtime WHERE name IN ($1,$2,$3)",
    ...Object.keys(intervals).map(packageKey),
  );
  return Object.keys(intervals).map((plan) => {
    const row = rows.find((r) => r.name === packageKey(plan));
    return row
      ? JSON.parse(row.setting)
      : {
          plan,
          name: "",
          description: "",
          amount: null,
          published: false,
          version: 0,
        };
  });
}

export async function plans() {
  if (!databaseConfigured()) return [];
  return (await readPackages()).filter((offer) => offer.published);
}

export async function savePackage(user, body) {
  check(can(user, "catalog"), "Administrator access required.", 403);
  const { plan, amount, published, version } = body;
  check(
    typeof plan === "string" && Object.hasOwn(intervals, plan),
    "Choose a billing period.",
  );
  check(
    typeof published === "boolean",
    "Choose whether to publish this package.",
  );
  check(
    typeof body.name === "string" && body.name.trim() && body.name.length <= 60,
    "Enter a package name of up to 60 characters.",
  );
  check(
    typeof body.description === "string" && body.description.length <= 160,
    "Keep the description to 160 characters.",
  );
  check(
    (!published && amount === null) ||
      (Number.isInteger(amount) && amount >= 1000 && amount <= 100000000),
    "Enter a whole UGX price between 1,000 and 100,000,000.",
  );
  const key = packageKey(plan);
  return transaction(async (run) => {
    const [prior] = await run(
      "SELECT setting FROM ak_runtime WHERE name=$1",
      key,
    );
    const current = prior ? JSON.parse(prior.setting).version : 0;
    const conflict = "This package has changed. Reload the page before saving.";
    check(version === current, conflict, 409);
    const offer = {
      plan,
      name: body.name.trim(),
      description: body.description.trim(),
      amount,
      published,
      version: current + 1,
    };
    const value = JSON.stringify(offer);
    const changed = prior
      ? await run(
          "UPDATE ak_runtime SET setting=$1 WHERE name=$2 AND setting=$3 RETURNING name",
          value,
          key,
          prior.setting,
        )
      : await run(
          "INSERT INTO ak_runtime(name,setting) VALUES($1,$2) ON CONFLICT DO NOTHING RETURNING name",
          key,
          value,
        );
    check(changed.length, conflict, 409);
    await run(
      "INSERT INTO ak_reviews(id,reviewer,action,subject,reason,created) VALUES($1,$2,$3,$4,$5,$6)",
      randomUUID(),
      user.id,
      "package",
      plan,
      value,
      Date.now(),
    );
    return offer;
  });
}

let installed = false;
export async function promotionsReady() {
  if (!databaseUrl() || installed) return true;
  const [row] = await query(
    "SELECT to_regclass('akiba.ak_promotions') IS NOT NULL AS ready",
  );
  installed = !!row.ready;
  return installed;
}

export function methods() {
  const mode = paymentMode();
  const enabled = process.env.AKIBA_PREMIUM_ENABLED === "1";
  return {
    hosted: hostedCheckout(),
    momo:
      mode === "local" || (enabled && mode !== "disabled" && !testCheckout()),
    stripe:
      (enabled ||
        (mode === "local" &&
          !/^(sk|rk)_live_/.test(process.env.STRIPE_SECRET_KEY))) &&
      !!(
        process.env.STRIPE_SECRET_KEY &&
        process.env.STRIPE_WEBHOOK_SECRET &&
        origin()
      ),
  };
}

function expiry(now, plan) {
  if (plan === "weekly") return now + 7 * day;
  // Retain the local billing day, clamping Jan 31 and leap days.
  const date = new Date(now + 3 * 3600000);
  const d = date.getUTCDate();
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() + (plan === "monthly" ? 1 : 12));
  const last = new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0),
  );
  date.setUTCDate(Math.min(d, last.getUTCDate()));
  return date.getTime() - 3 * 3600000;
}

export async function sellerPlans(owner) {
  if (!(await promotionsReady())) return [];
  return query(
    `SELECT a.id,a.product,a.plan,a.provider,a.amount,a.paid_until,a.status,p.title,p.published,(SELECT network FROM ak_orders WHERE id=a.id) AS network
     FROM ak_promotions a JOIN products p ON p.id=a.product
     WHERE a.owner=$1 AND (a.status='pending' OR a.paid_until>$2
        OR (a.provider='stripe' AND a.status IN ('active','ending')))
     ORDER BY a.created DESC`,
    owner,
    Date.now(),
  );
}

export async function subscribe(user, body, browser) {
  const { plan, provider, product, requestKey } = body;
  check(
    typeof plan === "string" && Object.hasOwn(intervals, plan),
    "Choose a billing period.",
  );
  check(
    (provider === "momo" || provider === "stripe") &&
      methods()[provider] &&
      (await promotionsReady()),
    "This payment method is unavailable.",
    503,
  );
  check(
    typeof product === "string" &&
      typeof requestKey === "string" &&
      /^[a-f0-9-]{36}$/.test(requestKey),
    "Check the product and request reference.",
  );
  const amount = body.amount,
    owner = user.id,
    key = digest(owner + ":" + requestKey);
  const phone = phoneNumber(body.phone),
    network = hostedCheckout() ? "kacyber" : body.network;
  const momo = provider === "momo",
    mode = momo
      ? paymentMode()
      : /^(sk|rk)_live_/.test(process.env.STRIPE_SECRET_KEY)
        ? "live"
        : "test";
  if (momo) {
    check(
      phone && (hostedCheckout() || Object.hasOwn(networks, network)),
      hostedCheckout()
        ? "Enter a Ugandan mobile number."
        : "Enter a valid mobile number and network.",
    );
    await checkMode();
  }
  const now = Date.now(),
    id = randomUUID();
  const result = await transaction(async (run) => {
    const [prior] = await run(
      "SELECT * FROM ak_promotions WHERE request_key=$1",
      key,
    );
    if (prior) {
      check(
        prior.product === product &&
          prior.plan === plan &&
          prior.provider === provider,
        "Use a new payment reference.",
        409,
      );
      check(
        prior.amount === amount && prior.mode === mode,
        "The checkout has changed. Refresh your subscriptions.",
        409,
      );
      return prior;
    }
    // Lock the published price until the new payment has been recorded.
    const [setting] = await run(
      "SELECT setting FROM ak_runtime WHERE name=$1" +
        (databaseUrl() ? " FOR SHARE" : ""),
      packageKey(plan),
    );
    const offer = setting && JSON.parse(setting.setting);
    check(
      offer?.published &&
        offer.amount === amount &&
        offer.version === body.version,
      "This package has changed. Refresh to review the available packages and prices.",
      409,
    );
    const [p] = await run(
      `SELECT p.title FROM products p LEFT JOIN details d ON d.product=p.id
      WHERE p.id=$1 AND p.owner=$2 AND p.published=1
        AND (nullif(d.category,'') IS NULL OR d.category IN (SELECT path FROM active_categories))
        AND NOT EXISTS(SELECT 1 FROM ak_wallets w WHERE w.member=p.owner AND w.suspended=1)`,
      product,
      owner,
    );
    check(p, "Choose one of your published products.", 403);
    const [recent] = await run(
      "SELECT count(*) AS n FROM ak_promotions WHERE owner=$1 AND created>$2",
      owner,
      now - 60000,
    );
    check(Number(recent.n) < 5, "Wait a minute before trying again.", 429);
    await run(
      "UPDATE ak_promotions SET status='ended' WHERE product=$1 AND paid_until<=$2 AND (status='ending' OR (provider='momo' AND status='active'))",
      product,
      now,
    );
    const added = await run(
      `INSERT INTO ak_promotions(id,owner,product,plan,amount,provider,mode,created,status,request_key)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,'pending',$9) ON CONFLICT DO NOTHING RETURNING id`,
      id,
      owner,
      product,
      plan,
      amount,
      provider,
      mode,
      now,
      key,
    );
    check(
      added.length,
      "This product already has a subscription or a pending payment. Refresh to see its status.",
      409,
    );
    if (momo) {
      const [recentPhone] = await run(
        "SELECT count(*) AS n FROM ak_orders WHERE phone=$1 AND created>$2",
        phone,
        now - 60000,
      );
      check(
        Number(recentPhone.n) < 5,
        "Wait a minute before trying again.",
        429,
      );
      await run(
        `INSERT INTO ak_orders(id,owner,product,buyer,browser,buyer_name,phone,network,tier,asset,stage,total,amount,mode,status,created,request_key)
        VALUES($1,$2,$3,$2,$4,'AKIBA Premium',$5,$6,$7,'','promotion',$8,$8,$9,'pending',$10,$11)`,
        id,
        owner,
        product,
        browser,
        phone,
        network,
        plan,
        amount,
        mode,
        now,
        key,
      );
    }
    return { id, status: "pending" };
  });
  if (result.id !== id && (momo || result.status !== "pending"))
    return { id: result.id, status: result.status };
  if (momo) {
    if (hostedCheckout()) return result;
    const outcome = await start({ id, phone, network, amount }).catch((e) =>
      e.rejected ? "REJECTED" : "UNKNOWN",
    );
    if (outcome === "REJECTED") {
      await settlePromotion({ id, amount }, "FAILED");
      return { id, status: "failed" };
    }
    return { id, status: "pending" };
  }
  return cardCheckout({ ...result, plan, amount }, user.email);
}

export async function settlePromotion(order, outcome) {
  if (!["COMPLETED", "FAILED"].includes(outcome)) return;
  const paid = outcome === "COMPLETED",
    now = Date.now();
  await transaction(async (run) => {
    const changed = await run(
      "UPDATE ak_orders SET status=$1,paid=$2 WHERE id=$3 AND status='pending' AND stage='promotion' RETURNING tier",
      paid ? "paid" : "failed",
      paid ? now : null,
      order.id,
    );
    if (!changed.length) return;
    const applied = await run(
      "UPDATE ak_promotions SET status=$1,paid_until=$2 WHERE id=$3 AND amount=$4 AND status='pending' AND provider='momo' RETURNING id",
      paid ? "active" : "failed",
      paid ? expiry(now, changed[0].tier) : 0,
      order.id,
      order.amount,
    );
    check(applied.length, "Promotion needs review.", 409);
    if (paid)
      await post(run, "promotion:" + order.id, order.id, [
        ["collections", -order.amount],
        ["platform", order.amount],
      ]);
  });
}

async function cardCheckout(row, email) {
  const client = stripe();
  check(
    row.checkout ||
      !row.created ||
      Date.now() - Number(row.created) < 23 * 3600000,
    "This checkout needs review. Please contact AKIBA support.",
    409,
  );
  let session;
  if (row.checkout)
    session = await client.checkout.sessions.retrieve(row.checkout);
  else {
    const metadata = { app: "akiba-premium", promotion: row.id };
    try {
      session = await client.checkout.sessions.create(
        {
          mode: "subscription",
          customer_email: email,
          metadata,
          subscription_data: { metadata },
          line_items: [
            {
              quantity: 1,
              price_data: {
                currency: "ugx",
                unit_amount: row.amount * 100,
                recurring: { interval: intervals[row.plan] },
                product_data: { name: "AKIBA Premium · " + row.plan },
              },
            },
          ],
          success_url: origin() + "/premium?return=success",
          cancel_url: origin() + "/premium?return=cancel",
        },
        { idempotencyKey: "premium-" + row.id },
      );
    } catch (e) {
      if (
        [400, 401, 403, 404].includes(e.statusCode) &&
        e.type !== "StripeIdempotencyError"
      )
        await query(
          "UPDATE ak_promotions SET status='failed' WHERE id=$1 AND status='pending'",
          row.id,
        );
      check(
        false,
        "Could not start card checkout. Check your subscription before retrying.",
        502,
      );
    }
    await query(
      "UPDATE ak_promotions SET checkout=$1 WHERE id=$2",
      session.id,
      row.id,
    );
  }
  if (session.status === "expired") {
    await query(
      "UPDATE ak_promotions SET status='failed' WHERE id=$1 AND status='pending'",
      row.id,
    );
    return { status: "failed" };
  }
  return { url: session.url, status: "pending", id: row.id };
}

export async function manageCard(user, row, action) {
  check(row.provider === "stripe", "Invalid billing method.");
  const client = stripe();
  if (action === "resume" && row.status === "pending")
    return cardCheckout(row, user.email);
  if (action === "cancel" && row.status === "pending" && row.checkout) {
    await client.checkout.sessions.expire(row.checkout);
    await query(
      "UPDATE ak_promotions SET status='failed' WHERE id=$1 AND status='pending'",
      row.id,
    );
    return { status: "failed" };
  }
  check(
    action === "cancel" && row.subscription && row.status === "active",
    "Cannot cancel this subscription.",
    409,
  );
  await client.subscriptions.update(row.subscription, {
    cancel_at_period_end: true,
  });
  await query(
    "UPDATE ak_promotions SET status='ending' WHERE id=$1 AND status='active'",
    row.id,
  );
  return { status: "ending" };
}

// Only called after signature verification. Invoice periods are absolute, so
// retries and older invoices can never grant an extra billing period.
export async function promotionEvent(type, data) {
  const details =
    data.parent?.subscription_details || data.subscription_details;
  const meta = type === "invoice.paid" ? details?.metadata : data.metadata;
  if (meta?.app !== "akiba-premium") return false;
  const id = meta.promotion;
  if (type === "checkout.session.expired")
    await query(
      "UPDATE ak_promotions SET status='failed' WHERE id=$1 AND checkout=$2 AND status='pending'",
      id,
      data.id,
    );
  if (
    type === "customer.subscription.updated" &&
    ["active", "past_due"].includes(data.status)
  ) {
    const [row] = await query(
      "SELECT id FROM ak_promotions WHERE id=$1 AND subscription=$2 AND status IN ('active','ending')",
      id,
      data.id,
    );
    if (row) {
      const current = await stripe().subscriptions.retrieve(data.id);
      await query(
        "UPDATE ak_promotions SET status=$1 WHERE id=$2 AND subscription=$3 AND status IN ('active','ending')",
        current.cancel_at_period_end ? "ending" : "active",
        id,
        data.id,
      );
    }
  }
  if (type === "customer.subscription.deleted")
    await query(
      "UPDATE ak_promotions SET status='ended',paid_until=0 WHERE id=$1 AND provider='stripe' AND (subscription=$2 OR (subscription IS NULL AND status='pending'))",
      id,
      data.id,
    );
  if (type === "invoice.paid") {
    const subscription = details.subscription || data.subscription;
    const line = data.lines?.data?.[0];
    const until = Number(line?.period?.end) * 1000;
    if (
      data.status !== "paid" ||
      data.currency !== "ugx" ||
      data.lines?.data?.length !== 1 ||
      !Number.isSafeInteger(until) ||
      until <= Date.now() ||
      typeof subscription !== "string"
    )
      return true;
    const [row] = await query(
      "SELECT * FROM ak_promotions WHERE id=$1 AND provider='stripe'",
      id,
    );
    if (
      !row ||
      row.amount * 100 !== data.amount_paid ||
      row.paid_until >= until ||
      (row.subscription && row.subscription !== subscription)
    )
      return true;
    const current = await stripe().subscriptions.retrieve(subscription);
    if (
      current.metadata?.promotion !== id ||
      current.metadata?.app !== "akiba-premium"
    )
      return true;
    if (current.status === "incomplete")
      throw Error("Subscription not active yet");
    if (current.status !== "active") return true;
    await query(
      `UPDATE ak_promotions SET paid_until=$1,subscription=$2,status=CASE WHEN status='ending' OR $3=1 THEN 'ending' ELSE 'active' END
      WHERE id=$4 AND paid_until<$1 AND status IN ('pending','active','ending') AND (subscription IS NULL OR subscription=$2)`,
      until,
      subscription,
      Number(current.cancel_at_period_end),
      id,
    );
  }
  return true;
}
