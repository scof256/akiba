import { databaseUrl } from "./database-config.mjs";
export function paymentMode() {
  if (
    process.env.AKIBA_SIMULATOR === "1" &&
    !process.env.VERCEL &&
    !databaseUrl()
  )
    return "local";
  if (
    process.env.PESAPAL_CONSUMER_KEY &&
    process.env.PESAPAL_CONSUMER_SECRET &&
    process.env.PESAPAL_IPN_ID
  )
    return process.env.PESAPAL_LIVE === "1"
      ? "pesapal-live"
      : "pesapal-sandbox";
  if (!process.env.PAWAPAY_TOKEN?.trim()) return "disabled";
  return process.env.PAWAPAY_LIVE === "1" ? "live" : "sandbox";
}
export function requireValue(condition, message, status = 400) {
  if (!condition) throw Object.assign(new Error(message), { http: status });
}
const supported = ["scholar", "build", "books", "shamba", "beats", "shots"];
export function allowedStores() {
  const enabled = process.env.AKIBA_STORES?.split(",").map((x) => x.trim());
  return enabled && process.env.AKIBA_STORES.trim()
    ? supported.filter((s) => enabled.includes(s))
    : supported;
}
