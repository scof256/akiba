import { query, transaction } from "./db";
import { authOrigin as appOrigin } from "./app-origin.mjs";
import { paymentMode, requireValue as check } from "./ak-config";
import { normalize, rate, validRate } from "./commerce.mjs";
export const hosted = () => paymentMode().startsWith("pesapal-");
export async function terms(run, id, channel, code, parent) {
  if (parent) {
    const [prior] = await run(
      "SELECT channel,promo FROM ak_sale_terms WHERE order_id=$1",
      parent,
    );
    channel = prior?.channel || "marketplace";
    code = prior?.promo || "";
  }
  check(
    Number.isInteger(rate) &&
      rate > 0 &&
      (!["live", "pesapal-live"].includes(paymentMode()) || validRate),
    "Set a valid UGX conversion rate before accepting payments.",
    503,
  );
  await run(
    "INSERT INTO ak_sale_terms VALUES($1,$2,$3,$4)",
    id,
    channel,
    normalize(code),
    rate,
  );
}
async function request(path, body, token) {
  const base =
    paymentMode() === "pesapal-live"
      ? "https://pay.pesapal.com/v3"
      : "https://cybqa.pesapal.com/pesapalv3";
  const r = await fetch(base + "/api/" + path, {
    method: body ? "POST" : "GET",
    redirect: "error",
    signal: AbortSignal.timeout(8000),
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
      ...(token ? { Authorization: "Bearer " + token } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  check(r.ok, "Pesapal is unavailable.", 502);
  const data = await r.json();
  if (
    data.error?.message === "Pending Payment" &&
    Number(data.status_code) === 0
  )
    return { pending: true };
  check(!data.error, "Pesapal could not process this request.", 502);
  return data;
}
async function token() {
  check(hosted(), "Checkout is unavailable.", 503);
  const result = await request("Auth/RequestToken", {
    consumer_key: process.env.PESAPAL_CONSUMER_KEY,
    consumer_secret: process.env.PESAPAL_CONSUMER_SECRET,
  });
  check(result.token, "Pesapal authentication failed.", 502);
  return result.token;
}
export async function submit({ id, amount, phone, email, currency = "UGX" }) {
  const origin = appOrigin();
  check(origin?.startsWith("https://"), "Set a secure app URL.", 503);
  const data = await request(
    "Transactions/SubmitOrderRequest",
    {
      id,
      currency,
      amount: currency === "USD" ? amount / 100 : amount,
      description: "AKIBA order",
      callback_url: origin + "/api/pesapal/return",
      notification_id: process.env.PESAPAL_IPN_ID,
      billing_address: {
        phone_number: phone,
        email_address: email,
        country_code: "UG",
      },
    },
    await token(),
  );
  const url = new URL(data.redirect_url);
  check(
    url.protocol === "https:" &&
      url.hostname.endsWith(".pesapal.com") &&
      data.order_tracking_id &&
      data.merchant_reference === id,
    "Invalid provider response.",
    502,
  );
  await query(
    "INSERT INTO ak_pesapal(id,tracking,mode,currency,amount,redirect,created) VALUES($1,$2,$3,$4,$5,$6,$7)",
    id,
    data.order_tracking_id,
    paymentMode(),
    currency,
    amount,
    url.href,
    Date.now(),
  );
  return { url: url.href };
}
export async function resume(row) {
  if (!hosted()) return row;
  const [stored] = await query(
    "SELECT redirect FROM ak_pesapal WHERE id=$1 AND state='pending' AND mode=$2",
    row.id,
    paymentMode(),
  );
  return stored ? { id: row.id, url: stored.redirect } : row;
}
export async function verify(id, amount, currency) {
  const [p] = await query(
    "SELECT * FROM ak_pesapal WHERE id=$1 AND mode=$2",
    id,
    paymentMode(),
  );
  if (!p) return "PENDING";
  check(
    amount === p.amount && p.currency === currency,
    "Unexpected order details.",
    409,
  );
  const data = await request(
    "Transactions/GetTransactionStatus?orderTrackingId=" +
      encodeURIComponent(p.tracking),
    null,
    await token(),
  );
  if (data.pending) return "PENDING";
  check(
    data.merchant_reference === id &&
      data.currency === currency &&
      Number(data.amount) === (currency === "USD" ? amount / 100 : amount) &&
      (!data.order_tracking_id || data.order_tracking_id === p.tracking),
    "Payment requires review.",
    409,
  );
  const code = Number(data.status_code);
  if (code === 3) {
    await transaction(async (run) => {
      await run("UPDATE ak_pesapal SET state='reversed' WHERE id=$1", id);
      await run(
        "UPDATE receipts SET state='refunded' WHERE payment=$1",
        "pesapal:" + p.tracking,
      );
      await run("UPDATE ak_licenses SET revoked=1 WHERE order_id=$1", id);
      await run(
        "UPDATE ak_bookings SET state='cancelled' WHERE id=$1 AND state='confirmed'",
        id,
      );
    });
    return "FAILED";
  }
  if (p.state === "reversed") return "FAILED";
  if (code === 2)
    await query(
      "UPDATE ak_pesapal SET state='failed' WHERE id=$1 AND state='pending'",
      id,
    );
  return code === 1 ? "COMPLETED" : code === 2 ? "FAILED" : "PENDING";
}

// Serialize delivery against a reversal even if two authenticated status lookups finish out of order.
export async function claimPayment(run, id) {
  const changed = await run(
    "UPDATE ak_pesapal SET state='paid' WHERE id=$1 AND state IN ('pending','paid') RETURNING id",
    id,
  );
  check(changed.length, "Payment cannot be released.", 409);
}
