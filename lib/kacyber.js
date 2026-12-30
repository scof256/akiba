import { createHmac, timingSafeEqual } from "node:crypto";
import {
  hostedCheckout,
  paymentMode,
  requireValue as check,
} from "./ak-config";
import { appOrigin } from "./app-origin.mjs";
import { query } from "./db";

const checkoutHost = "https://kacyberpay.com";
const sandboxHost = "https://sandbox.kacyber.africa";
const mismatch = "KaCyberPay payment details need review.";
const unavailable =
  "Could not reach KaCyberPay. Check your order before trying again.";
const uuid = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i;

async function request(row, id, body) {
  check(
    hostedCheckout() && row.network === "kacyber" && row.mode === paymentMode(),
    "KaCyberPay is unavailable for this order.",
    503,
  );
  const host = row.mode === "live" ? checkoutHost : sandboxHost;
  const response = await fetch(
    host +
      "/api/v1/checkout/sessions" +
      (id ? "/" + encodeURIComponent(id) : ""),
    {
      method: body ? "POST" : "GET",
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(9000),
      headers: {
        "X-app-id": process.env.KACYBER_APP_ID.trim(),
        "X-API-Key": process.env.KACYBER_API_KEY.trim(),
        "Content-Type": "application/json",
        ...(body ? { "Idempotency-Key": row.id } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    },
  ).catch(() => null);
  if (body && [400, 401, 403, 422].includes(response?.status))
    throw Object.assign(
      new Error("KaCyberPay declined the checkout request."),
      { rejected: true, http: 502 },
    );
  check(response?.ok, unavailable, 502);
  const data = await response.json().catch(() => null);
  check(data && typeof data === "object", unavailable, 502);
  return data;
}

function matches(row, data) {
  return (
    (data.amount === row.amount || data.amount === String(row.amount)) &&
    data.currency === "UGX" &&
    (data.reference == null || data.reference === row.id)
  );
}

function trustedUrl(value, mode) {
  check(typeof value === "string" && URL.canParse(value), mismatch, 502);
  const url = new URL(value);
  check(
    (url.origin === checkoutHost ||
      (mode === "sandbox" && url.origin === sandboxHost)) &&
      !url.username &&
      !url.password &&
      /^\/pay\/[\w.-]+$/.test(url.pathname),
    mismatch,
    502,
  );
  return url.href;
}
async function session(row) {
  const [record] = await query(
    "SELECT session_id,checkout_url FROM ak_kacyber_sessions WHERE order_id=$1",
    row.id,
  );
  return record;
}

// Only called after the existing product, ticket or promotion checks. The same
// order key and request body survive a timeout or concurrent browser retry.
export async function openSession(row) {
  const existing = await session(row);
  if (existing) {
    const current = await hostedStatus(row, existing);
    return current === "OPEN"
      ? trustedUrl(existing.checkout_url, row.mode)
      : undefined;
  }
  const base = appOrigin();
  const path =
    row.stage === "event"
      ? "/events/tickets/" + row.id
      : row.stage === "promotion"
        ? "/premium"
        : "/vault";
  const result = await request(row, null, {
    amount: row.amount,
    currency: "UGX",
    reference: row.id,
    title:
      row.stage === "event"
        ? "AKIBA tickets"
        : row.stage === "promotion"
          ? "AKIBA Premium"
          : "AKIBA purchase",
    customer: { phone: row.phone },
    allowedMethods: ["MOBILEMONEY", "CARD", "KACYBERPAY"],
    successUrl: base + path,
    cancelUrl: base + path + "?payment=closed",
    ...(base.startsWith("https://")
      ? { callbackUrl: base + "/api/v1/webhooks/kacyber" }
      : {}),
  });
  check(
    typeof result.id === "string" &&
      /^[\w-]{1,128}$/.test(result.id) &&
      matches(row, result),
    mismatch,
    502,
  );
  const url = trustedUrl(result.url, row.mode);
  await query(
    "INSERT INTO ak_kacyber_sessions(order_id,session_id,checkout_url,created) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING",
    row.id,
    result.id,
    url,
    Date.now(),
  );
  const bound = await session(row);
  check(bound?.session_id === result.id, mismatch, 409);
  return result.status === "OPEN"
    ? trustedUrl(bound.checkout_url, row.mode)
    : undefined;
}

// A redirect, including a cancel redirect, never decides fulfilment.
export async function hostedStatus(row, saved) {
  const record = saved || (await session(row));
  check(record, "Checkout is still being prepared.", 503);
  const current = await request(row, record.session_id);
  check(
    current.id === record.session_id && matches(row, current),
    mismatch,
    409,
  );
  if (current.status === "PAID") return "COMPLETED";
  if (["FAILED", "EXPIRED", "CANCELLED", "CANCELED"].includes(current.status))
    return "FAILED";
  return current.status === "OPEN" ? "OPEN" : "PENDING";
}

export async function verifyCallback(raw, signature) {
  const secret = process.env.KACYBER_CALLBACK_SECRET?.trim();
  check(
    hostedCheckout() &&
      secret &&
      typeof signature === "string" &&
      /^sha256=[a-f\d]{64}$/.test(signature),
    "Invalid signature.",
    403,
  );
  const expected = createHmac("sha256", secret).update(raw).digest();
  check(
    timingSafeEqual(expected, Buffer.from(signature.slice(7), "hex")),
    "Invalid signature.",
    403,
  );
  let event;
  try {
    event = JSON.parse(raw.toString("utf8"));
  } catch {
    check(false, "Invalid callback.", 400);
  }
  check(
    typeof event?.reference === "string" &&
      uuid.test(event.reference) &&
      typeof event.session_id === "string" &&
      ((event.event === "checkout.session.completed" &&
        event.status === "COMPLETED" &&
        event.checkoutStatus === "PAID") ||
        (event.event === "checkout.session.failed" &&
          event.status === "FAILED")),
    "Invalid checkout event.",
    400,
  );
  const [row] = await query(
    "SELECT o.*,s.session_id FROM ak_orders o LEFT JOIN ak_kacyber_sessions s ON s.order_id=o.id WHERE o.id=$1 AND o.network='kacyber' AND o.mode=$2",
    event.reference,
    paymentMode(),
  );
  check(
    row && matches(row, event) && (!event.Currency || event.Currency === "UGX"),
    mismatch,
    409,
  );
  check(row.session_id, "Session not recorded yet.", 503);
  check(row.session_id === event.session_id, mismatch, 409);
  return row;
}
