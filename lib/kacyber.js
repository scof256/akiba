import { createHmac, timingSafeEqual } from "node:crypto";
import {
  hostedCheckout,
  paymentMode,
  requireValue as check,
} from "./ak-config";
import { appOrigin } from "./app-origin.mjs";
import { mobileMethod } from "./uganda";
import { query } from "./db";

const checkoutHost = "https://kacyberpay.com";
const sandboxHost = "https://sandbox.kacyber.africa";
const mismatch = "KaCyberPay payment details need review.";
const unavailable =
  "Could not reach KaCyberPay. Check your order before trying again.";
const uuid = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i;

async function request(row, id, body, method = "hosted") {
  check(
    hostedCheckout() && row.network === "kacyber" && row.mode === paymentMode(),
    "KaCyberPay is unavailable for this order.",
    503,
  );
  const host = row.mode === "live" ? checkoutHost : sandboxHost;
  const card = method === "card";
  const enquiry = mobileMethod(method) && !body;
  const path = card
    ? "/cards/collections"
    : mobileMethod(method)
      ? "/momo/collections"
      : "/checkout/sessions";
  const key = process.env.KACYBER_API_KEY.trim();
  const response = await fetch(
    host +
      "/api/v1" +
      (enquiry
        ? "/transactions/status?reference=" + encodeURIComponent(id)
        : path + (id ? "/" + encodeURIComponent(id) : "")),
    {
      method: body ? "POST" : "GET",
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(9000),
      headers: {
        ...(card
          ? { Authorization: "Bearer " + key }
          : {
              "X-app-id": process.env.KACYBER_APP_ID.trim(),
              "X-API-Key": key,
            }),
        "Content-Type": "application/json",
        ...(body && !mobileMethod(method) ? { "Idempotency-Key": row.id } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    },
  ).catch(() => null);
  if (body && [400, 401, 403, 413, 415, 422].includes(response?.status))
    throw Object.assign(
      new Error("KaCyberPay declined the checkout request."),
      { rejected: true, http: 502 },
    );
  check(
    response?.ok &&
      (!mobileMethod(method) || response.status === (enquiry ? 200 : 202)),
    unavailable,
    502,
  );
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

function trustedUrl(value, mode, method) {
  check(typeof value === "string" && URL.canParse(value), mismatch, 502);
  const url = new URL(value);
  check(
    (url.origin === checkoutHost ||
      (mode === "sandbox" && url.origin === sandboxHost)) &&
      !url.username &&
      !url.password &&
      (method === "card"
        ? /^\/checkout\/[\w-][\w.-]*$/
        : /^\/pay\/[\w.-]+$/
      ).test(url.pathname),
    mismatch,
    502,
  );
  return url.href;
}
async function session(row) {
  const [record] = await query(
    "SELECT session_id,checkout_url,(SELECT setting FROM ak_runtime WHERE name='collection:'||order_id) AS method FROM ak_kacyber_sessions WHERE order_id=$1",
    row.id,
  );
  return record;
}

// Only called after the existing product, ticket or promotion checks. The same
// order key and request body survive a timeout or concurrent browser retry.
async function saveSession(row, id, url) {
  check(
    typeof id === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(id),
    mismatch,
    502,
  );
  await query(
    "INSERT INTO ak_kacyber_sessions(order_id,session_id,checkout_url,created) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING",
    row.id,
    id,
    url,
    Date.now(),
  );
  const bound = await session(row);
  check(bound?.session_id === id, mismatch, 409);
  return bound;
}

export async function openSession(row) {
  const method = row.collection_method || "hosted";
  const existing = await session(row);
  if (existing) {
    // A retry must never send another handset prompt.
    if (mobileMethod(existing.method)) return;
    const current = await hostedStatus(row, existing);
    return current === "OPEN"
      ? trustedUrl(existing.checkout_url, row.mode, method)
      : undefined;
  }
  const base = appOrigin();
  if (mobileMethod(method)) {
    const data = await request(
      row,
      null,
      {
        externalReferenceID: row.id,
        customerName: row.buyer_name,
        narration: "AKIBA order " + row.id,
        Currency: "UGX",
        amount: row.amount,
        msisdn: row.phone,
        network: method.toUpperCase(),
      },
      method,
    );
    check(
      (data.success === "true" || data.success === true) &&
        data.status === "pending",
      mismatch,
      502,
    );
    await saveSession(row, data.kacyberReference, "");
    return;
  }
  if (method === "card") {
    const data = await request(
      row,
      null,
      {
        reference: row.id,
        currency: "UGX",
        amount: row.amount,
        description: "AKIBA purchase",
        customer: { name: row.buyer_name, phone: row.phone },
        redirectUrl: base + "/vault",
        cancelUrl: base + "/vault?payment=closed",
        ...(base.startsWith("https://")
          ? { callbackUrl: base + "/api/v1/webhooks/kacyber" }
          : {}),
      },
      method,
    );
    check(matches(row, data) && data.reference === row.id, mismatch, 502);
    const url =
      data.status === "PENDING"
        ? trustedUrl(data.paymentUrl, row.mode, method)
        : "";
    const bound = await saveSession(row, data.id, url);
    return url ? trustedUrl(bound.checkout_url, row.mode, method) : undefined;
  }
  // Generic sessions serve tickets, promotions and older product forms.
  // A new product checkout requests only the method the buyer selected.
  const allowedMethods =
    method === "hosted_momo"
      ? ["MOBILEMONEY"]
      : method === "hosted_card"
        ? ["CARD"]
        : ["MOBILEMONEY", "CARD"];
  check(
    ["hosted", "hosted_momo", "hosted_card"].includes(method),
    mismatch,
    409,
  );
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
    allowedMethods,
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
  const bound = await saveSession(row, result.id, url);
  return result.status === "OPEN"
    ? trustedUrl(bound.checkout_url, row.mode)
    : undefined;
}

// The enquiry may redact the phone number, e.g. +256****9927. Match every
// visible digit. Only the server's stored collection reference identifies a sale.
function matchesPhone(value, phone) {
  if (typeof value !== "string") return false;
  const digits = value.replace(/^\+/, "");
  if (digits === phone) return true;
  const masked = /^(256\d{0,4})\*{1,5}(\d{4})$/.exec(digits);
  return !!masked && phone.startsWith(masked[1]) && phone.endsWith(masked[2]);
}

async function mobileStatus(row, record) {
  const current = await request(row, record.session_id, null, record.method);
  check(
    (current.success === "true" || current.success === true) &&
      current.transactionType === "mobile_collection" &&
      current.reference === record.session_id &&
      (current.externalReference == null ||
        current.externalReference === row.id) &&
      (current.externalReferenceID == null ||
        current.externalReferenceID === row.id) &&
      current.Currency === "UGX" &&
      (current.amount === row.amount ||
        current.amount === String(row.amount)) &&
      current.network === record.method.toUpperCase() &&
      matchesPhone(current.msisdn, row.phone),
    mismatch,
    409,
  );
  if (current.status === "COMPLETED") return "COMPLETED";
  return ["FAILED", "EXPIRED"].includes(current.status) ? "FAILED" : "PENDING";
}

// A redirect, including a cancel redirect, never decides fulfilment.
export async function hostedStatus(row, saved) {
  const record = saved || (await session(row));
  check(record, "Checkout is still being prepared.", 503);
  if (mobileMethod(record.method)) return mobileStatus(row, record);
  const current = await request(row, record.session_id, null, record.method);
  check(
    current.id === record.session_id && matches(row, current),
    mismatch,
    409,
  );
  if (record.method === "card") {
    check(current.reference === row.id, mismatch, 409);
    if (current.status === "SUCCESSFUL") return "COMPLETED";
    if (current.status === "PENDING") return "OPEN";
    return ["FAILED", "EXPIRED"].includes(current.status)
      ? "FAILED"
      : "PENDING";
  }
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
  const mobile =
    event?.transactionType === "mobile_collection" &&
    !Object.hasOwn(event, "event");
  const reference = mobile ? event.externalReference : event?.reference;
  check(
    typeof reference === "string" &&
      uuid.test(reference) &&
      (mobile
        ? ["COMPLETED", "FAILED"].includes(event.status)
        : typeof event.session_id === "string" &&
          ((event.event === "checkout.session.completed" &&
            event.status === "COMPLETED" &&
            event.checkoutStatus === "PAID") ||
            (event.event === "checkout.session.failed" &&
              event.status === "FAILED"))),
    "Invalid checkout event.",
    400,
  );
  const [row] = await query(
    "SELECT o.*,s.session_id,(SELECT setting FROM ak_runtime WHERE name='sandbox-result:'||o.id) AS test_result,(SELECT setting FROM ak_runtime WHERE name='collection:'||o.id) AS method FROM ak_orders o LEFT JOIN ak_kacyber_sessions s ON s.order_id=o.id WHERE o.id=$1 AND o.network='kacyber' AND o.mode=$2",
    reference,
    paymentMode(),
  );
  check(row && mobile === mobileMethod(row.method), mismatch, 409);
  if (row.test_result) row.status = row.test_result;
  if (mobile) {
    check(
      event.Currency === "UGX" &&
        event.amount === row.amount &&
        event.msisdn === row.phone &&
        event.network === row.method.toUpperCase() &&
        typeof event.kacyberReference === "string",
      mismatch,
      409,
    );
    // A signed outcome can arrive before the 202 response or after a timeout.
    if (!row.session_id) await saveSession(row, event.kacyberReference, "");
    else check(event.kacyberReference === row.session_id, mismatch, 409);
    return { row, signedMobileOutcome: event.status };
  }
  check(
    row && matches(row, event) && (!event.Currency || event.Currency === "UGX"),
    mismatch,
    409,
  );
  if (row.method === "card") {
    check(
      (event.collection_id ?? event.session_id) === row.session_id,
      mismatch,
      409,
    );
    return { row };
  }
  check(row.session_id, "Session not recorded yet.", 503);
  check(row.session_id === event.session_id, mismatch, 409);
  return { row };
}
