import { paymentMode, requireValue as check } from "./ak-config";
export const provider = (network) =>
  network === "mtn"
    ? process.env.PAWAPAY_MTN_PROVIDER || "MTN_MOMO_UGA"
    : process.env.PAWAPAY_AIRTEL_PROVIDER || "AIRTEL_OAPI_UGA";
export async function gateway(path, body) {
  check(
    process.env.PAWAPAY_TOKEN?.trim() &&
      paymentMode() === (process.env.PAWAPAY_LIVE === "1" ? "live" : "sandbox"),
    "The original payment provider is unavailable.",
    503,
  );
  const base =
    paymentMode() === "live"
      ? "https://api.pawapay.io"
      : "https://api.sandbox.pawapay.io";
  const response = await fetch(base + "/v2/" + path, {
    method: body ? "POST" : "GET",
    redirect: "error",
    signal: AbortSignal.timeout(8000),
    headers: {
      Authorization: "Bearer " + process.env.PAWAPAY_TOKEN,
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!response.ok)
    throw Object.assign(
      new Error(
        "Mobile Money provider unavailable. Check the order again shortly.",
      ),
      { http: 502, rejected: [400, 401, 403, 422].includes(response.status) },
    );
  return response.json();
}
function party(row) {
  return {
    type: "MMO",
    accountDetails: { phoneNumber: row.phone, provider: provider(row.network) },
  };
}
export async function start(row, payout = false) {
  if (paymentMode() === "local") return "ACCEPTED";
  return (
    await gateway(payout ? "payouts" : "deposits", {
      [payout ? "payoutId" : "depositId"]: row.id,
      [payout ? "recipient" : "payer"]: party(row),
      amount: String(row.amount),
      currency: "UGX",
      customerMessage: payout ? "AKIBA earnings" : "AKIBA order",
    })
  ).status;
}
// Neither browser responses nor callback bodies authorize delivery. Re-read the provider record.
export async function status(row, payout = false) {
  if (paymentMode() === "local") return payout ? "COMPLETED" : "PENDING";
  const result = await gateway((payout ? "payouts/" : "deposits/") + row.id);
  if (result.status !== "FOUND")
    return result.status === "NOT_FOUND" ? "MISSING" : "PENDING";
  const d = result.data;
  const account = (payout ? d.recipient : d.payer)?.accountDetails;
  check(
    (payout ? d.payoutId : d.depositId) === row.id &&
      d.currency === "UGX" &&
      d.country === "UGA" &&
      Number(d.amount) === row.amount &&
      account?.phoneNumber === row.phone &&
      account.provider === provider(row.network),
    "The provider record needs review.",
    409,
  );
  return d.status;
}

export async function post(run, event, order, legs) {
  check(
    legs.reduce((sum, [, amount]) => sum + amount, 0) === 0,
    "Unbalanced transaction.",
    500,
  );
  for (const [account, delta, member = null] of legs) {
    await run(
      "INSERT INTO ak_postings VALUES($1,$2,$3,$4,$5,$6)",
      event,
      account,
      member,
      order,
      delta,
      Date.now(),
    );
  }
}
