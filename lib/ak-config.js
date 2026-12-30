import { databaseUrl } from "./database-config.mjs";
import { appOrigin } from "./app-origin.mjs";

function kacyberMode() {
  const env = process.env;
  const credentials = [
    env.KACYBER_APP_ID,
    env.KACYBER_API_KEY,
    env.KACYBER_CALLBACK_SECRET,
  ];
  if (!credentials.some((v) => v?.trim()) && !env.KACYBER_ENV?.trim())
    return null;
  const mode = env.KACYBER_ENV?.trim() || "sandbox";
  const base = appOrigin();
  if (
    !credentials.every((v) => v?.trim()) ||
    !["sandbox", "live"].includes(mode) ||
    !base ||
    (mode === "live" &&
      (!base.startsWith("https://") ||
        /^kcy_(test|sandbox)_/.test(env.KACYBER_API_KEY.trim()))) ||
    (env.VERCEL_ENV === "production" && mode !== "live") ||
    (mode === "sandbox" && env.KACYBER_API_KEY.trim().startsWith("kcy_live_"))
  )
    return "disabled";
  return mode;
}
export function hostedCheckout() {
  const mode = kacyberMode();
  return (mode === "sandbox" || mode === "live") && paymentMode() === mode;
}
export function paymentMode() {
  if (
    process.env.AKIBA_SIMULATOR === "1" &&
    !process.env.VERCEL &&
    !databaseUrl()
  )
    return "local";
  // A partial KaCyber configuration must never charge through another gateway.
  const hosted = kacyberMode();
  if (hosted) return hosted;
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
