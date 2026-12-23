import { hosted, submit, claimPayment } from "./pesapal";
import { promos, normalize, commission } from "./commerce.mjs";
import { appOrigin as origin } from "./app-origin.mjs";
import { checkMode } from "./vault";
import { databaseUrl } from "./database-config.mjs";
import Stripe from "stripe";
import { randomUUID } from "node:crypto";
import { query, transaction } from "./db";
import { cartId, cartLines, columns, catalog } from "./catalog";
import { unit, total } from "./price";
export const stripe = () => new Stripe(process.env.STRIPE_SECRET_KEY);
export const demo = () =>
  !process.env.VERCEL && !databaseUrl() && process.env.DEMO_CHECKOUT === "1";
export { appOrigin as origin } from "./app-origin.mjs";

async function fulfill(order, session) {
  const items = JSON.parse(order.items);
  const cost = total(items),
    tax = session.total_details?.amount_tax || 0;
  if (session.amount_total !== cost + tax || session.payment_status !== "paid")
    throw Error("Payment mismatch");
  // Commit the entire basket in one statement. A return URL and webhook may race.
  const params = [];
  let remainder = tax;
  const values = items.map((item, i) => {
    const amount = unit(item) * item.qty;
    const share = !cost
      ? 0
      : i === items.length - 1
        ? remainder
        : Math.floor((tax * amount) / cost);
    remainder -= share;
    const row = [
      order.id + "-" + i,
      order.buyer,
      item.id,
      item.qty,
      item.variant,
      amount,
      item.fee,
      share,
      Date.now(),
      "paid",
      session.payment_intent || "",
      session.subscription || "",
      session.customer || "",
      0,
      item.referrer || "",
    ];
    return "(" + row.map((v) => "$" + params.push(v)).join(",") + ")";
  });
  const inserted = await transaction(async (run) => {
    if (session.payment_intent?.startsWith("pesapal:"))
      await claimPayment(run, order.id);
    return run(
      "INSERT INTO receipts VALUES " +
        values.join(",") +
        " ON CONFLICT DO NOTHING RETURNING product",
      ...params,
    );
  });
  if (inserted.length) {
    for (const item of items)
      await query(
        "DELETE FROM cart WHERE cart_id=$1 AND product=$2 AND variant=$3",
        item.cart || order.buyer,
        item.id,
        item.variant,
      );
    await query(
      "INSERT INTO inbox SELECT id,$1,$2 FROM messages WHERE owner=$3 AND kind='workflows' ON CONFLICT DO NOTHING",
      order.buyer,
      Date.now(),
      items[0].owner,
    );
  }
}
export async function complete(session) {
  const { order, buyer, app } = session.metadata || {};
  if (app !== "akiba" || !order || session.payment_status !== "paid")
    return false;
  const [pending] = await query(
    "SELECT * FROM intents WHERE id=$1 AND buyer=$2",
    order,
    buyer,
  );
  if (!pending) return false;
  await fulfill(pending, session);
  return true;
}
export async function checkout({ req, user, action, field, go, fail }) {
  const lines =
    action === "buy"
      ? await query(
          `SELECT ${columns},1 AS qty,'' AS variant FROM ${catalog} WHERE p.id=$1 AND p.published=1`,
          field("id"),
        )
      : await cartLines(req, user);
  if (lines.some((p) => p.slug))
    return fail("Use Mobile Money on the product page.");
  if (!lines.length) return fail("No available items");
  const owner = lines[0].owner;
  if (
    owner === user.id ||
    lines.some(
      (p) => p.owner !== owner || !p.variants.split("\n").includes(p.variant),
    )
  )
    return fail("Review your cart before checkout");
  const recurring = lines.some((p) => p.kind === "membership");
  if (recurring && user.guest) return fail("Please log in for memberships");
  if (recurring && (lines.length !== 1 || lines[0].qty !== 1 || !total(lines)))
    return fail("Memberships require a separate paid checkout");
  if (
    recurring &&
    (
      await query(
        "SELECT id FROM receipts WHERE buyer=$1 AND product=$2 AND state='paid'",
        user.id,
        lines[0].id,
      )
    ).length
  )
    return go("/library");
  if (action === "buy") {
    const key = normalize(field("code"));
    if (key && !Object.hasOwn(promos, key)) return fail("Unknown promo code");
    lines[0].percent = promos[key] || 0;
    lines[0].referrer = field("ref");
  }
  const amount = total(lines);
  const pesapal = hosted() && !recurring;
  if (amount && !demo() && !pesapal && !process.env.STRIPE_SECRET_KEY)
    return fail("Payments unavailable", 503);
  const items = lines.map(({ id, qty, variant, price, percent, referrer }) => ({
    id,
    qty,
    variant,
    price,
    percent,
    referrer,
    owner,
    cart: cartId(req, null, user),
    fee: 0,
  }));
  for (const item of items)
    item.fee = commission(
      unit(item) * item.qty,
      item.referrer === "discover" ? "marketplace" : "direct",
    );
  const fee = items.reduce((sum, item) => sum + item.fee, 0);
  const order = {
    id: randomUUID(),
    buyer: user.id,
    items: JSON.stringify(items),
  };
  if (!amount || demo()) {
    await fulfill(order, {
      payment_status: "paid",
      amount_total: amount,
      subscription: recurring ? "demo-" + order.id : "",
    });
    return go("/library");
  }
  if (pesapal) {
    try {
      await checkMode();
    } catch (e) {
      return fail(e.http ? e.message : "Checkout unavailable.", e.http || 503);
    }
    await query(
      "INSERT INTO intents VALUES($1,$2,$3,$4)",
      order.id,
      user.id,
      order.items,
      Date.now(),
    );
    try {
      const result = await submit({
        id: order.id,
        amount,
        email: user.email,
        currency: "USD",
      });
      return go(result.url);
    } catch {
      return fail("Pesapal checkout could not open. Please try again.", 502);
    }
  }
  const [seller] = await query(
    "SELECT account FROM destinations WHERE owner=$1",
    owner,
  );
  if (!seller)
    return fail("The creator must connect a payout account first.", 409);
  const client = stripe();
  const account = await client.accounts.retrieve(seller.account);
  if (!account.charges_enabled || !account.payouts_enabled)
    return fail("Creator verification is incomplete.", 409);
  await query(
    "INSERT INTO intents VALUES($1,$2,$3,$4)",
    order.id,
    user.id,
    order.items,
    Date.now(),
  );
  const metadata = { app: "akiba", buyer: user.id, order: order.id };
  const transfer_data = { destination: seller.account };
  const session = await client.checkout.sessions.create({
    mode: recurring ? "subscription" : "payment",
    customer_email: user.email,
    metadata,
    automatic_tax: { enabled: process.env.STRIPE_TAX === "1" },
    ...(recurring
      ? {
          subscription_data: {
            transfer_data,
            application_fee_percent: Math.round((fee / amount) * 10000) / 100,
            metadata,
          },
        }
      : {
          payment_intent_data: {
            transfer_data,
            application_fee_amount: fee,
            metadata,
          },
        }),
    line_items: lines.map((p) => ({
      quantity: p.qty,
      price_data: {
        currency: "usd",
        unit_amount: unit(p),
        tax_behavior: "exclusive",
        ...(recurring ? { recurring: { interval: "month" } } : {}),
        product_data: { name: p.title + (p.variant ? " — " + p.variant : "") },
      },
    })),
    success_url: origin() + "/api/complete?session={CHECKOUT_SESSION_ID}",
    cancel_url: origin() + "/checkout",
  });
  return go(session.url);
}
export async function paymentAction(ctx) {
  const { user, go, fail, action, field, req } = ctx;
  if (action === "buy" || action === "pay") return checkout(ctx);
  if (action === "complete") {
    if (!process.env.STRIPE_SECRET_KEY || !req.query.session)
      return fail("Missing checkout");
    const session = await stripe().checkout.sessions.retrieve(
      req.query.session,
    );
    if (session.metadata?.buyer !== user.id || !(await complete(session)))
      return fail("Payment pending");
    return go("/library");
  }
  if (action === "connect") {
    if (!process.env.STRIPE_SECRET_KEY)
      return fail("Stripe Connect is not configured", 503);
    const client = stripe();
    const [dest] = await query(
      "SELECT account FROM destinations WHERE owner=$1",
      user.id,
    );
    const account =
      dest?.account ||
      (await client.accounts.create({ type: "express", email: user.email })).id;
    if (!dest)
      await query("INSERT INTO destinations VALUES($1,$2)", user.id, account);
    const link = await client.accountLinks.create({
      account,
      refresh_url: origin() + "/settings/payments",
      return_url: origin() + "/payouts",
      type: "account_onboarding",
    });
    return go(link.url);
  }
  if (action === "portal") {
    const [r] = await query(
      "SELECT customer FROM receipts WHERE buyer=$1 AND id=$2",
      user.id,
      field("id"),
    );
    if (!r?.customer) return fail("No billing account");
    return go(
      (
        await stripe().billingPortal.sessions.create({
          customer: r.customer,
          return_url: origin() + "/library",
        })
      ).url,
    );
  }
  if (action === "refund") {
    const [r] = await query(
      "SELECT r.* FROM receipts r JOIN products p ON p.id=r.product WHERE p.owner=$1 AND r.id=$2 AND r.state='paid'",
      user.id,
      field("id"),
    );
    if (!r || r.subscription) return fail("Cannot refund this order here");
    if (r.payment?.startsWith("pesapal:"))
      return fail("Issue this refund through Pesapal.", 409);
    if (r.payment) {
      await stripe().refunds.create(
        {
          payment_intent: r.payment,
          reverse_transfer: true,
          refund_application_fee: true,
        },
        { idempotencyKey: "refund-" + r.payment },
      );
      await query(
        "UPDATE receipts SET state='refunded' WHERE payment=$1",
        r.payment,
      );
    } else if (!r.amount || demo()) {
      if (r.id.startsWith("legacy-"))
        return fail("Review legacy payments in the original processor");
      await query(
        "UPDATE receipts SET state='refunded' WHERE id LIKE $1",
        r.id.slice(0, 37) + "%",
      );
    } else return fail("No processor reference");
    return go("/sales");
  }
}
