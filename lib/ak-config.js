import { databaseUrl } from "./database-config.mjs";
import { appOrigin } from "./app-origin.mjs";

// Admin diagnostics and the checkout gate use the same decisions. No values
// from merchant credentials are returned to the caller.
export function kaCyberConfig() {
  const env = process.env;
  const missing = [
    "KACYBER_APP_ID",
    "KACYBER_API_KEY",
    "KACYBER_CALLBACK_SECRET",
  ].filter((key) => !env[key]?.trim());
  const configured = missing.length !== 3 || !!env.KACYBER_ENV?.trim();
  const mode = env.KACYBER_ENV?.trim() || "sandbox";
  const base = appOrigin();
  const issues = [];
  if (missing.length)
    issues.push("Set " + missing.join(", ") + " on the server.");
  if (!["sandbox", "live"].includes(mode))
    issues.push("Use live or sandbox for KACYBER_ENV.");
  if (!base || (mode === "live" && !base.startsWith("https://")))
    issues.push("Set APP_URL to the public HTTPS site origin.");
  if (env.VERCEL_ENV === "production" && mode !== "live")
    issues.push(
      "Production requires KACYBER_ENV=live and live credentials. Use a separate preview deployment for sandbox tests.",
    );
  const apiKey = env.KACYBER_API_KEY?.trim() || "";
  if (
    (mode === "live" && /^kcy_(test|sandbox)_/.test(apiKey)) ||
    (mode === "sandbox" && apiKey.startsWith("kcy_live_"))
  )
    issues.push("Use an API key that matches KACYBER_ENV.");
  return {
    mode: !configured ? null : issues.length ? "disabled" : mode,
    issues,
  };
}
function kacyberMode() {
  return kaCyberConfig().mode;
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

// Direct collections require merchant activation. Hosted checkout stays available.
export function collectionMethods() {
  if (!hostedCheckout()) return [];
  const configured =
    process.env.KACYBER_DIRECT_METHODS ??
    (paymentMode() === "sandbox" ? "momo,card" : "");
  const enabled = configured.split(",").map((x) => x.trim());
  return [
    ...(enabled.includes("momo") ? ["mtn", "airtel"] : []),
    ...(enabled.includes("card") ? ["card"] : []),
  ];
}
export const testCheckout = () =>
  hostedCheckout() && paymentMode() === "sandbox";
