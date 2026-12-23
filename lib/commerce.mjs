export const week = 7 * 86400000;
export const promos = { AKIBA20: 20, SUMMIT50: 50 };
export const normalize = (value) =>
  String(value || "")
    .trim()
    .toUpperCase();
export function discount(amount, code) {
  const key = normalize(code);
  if (key && !Object.hasOwn(promos, key))
    throw Object.assign(Error("Invalid promo code."), { http: 400 });
  return Math.round((amount * (100 - (promos[key] || 0))) / 100);
}
export const commission = (amount, channel) =>
  Math.round((amount * (channel === "marketplace" ? 20 : 10)) / 100);
const configuredRate = Number(process.env.NEXT_PUBLIC_UGX_PER_USD);
export const validRate =
  Number.isSafeInteger(configuredRate) &&
  configuredRate >= 1 &&
  configuredRate <= 1000000;
export const rate = validRate ? configuredRate : 3700;
export const equivalent = (amount, currency = "USD") =>
  currency === "USD"
    ? "≈ UGX " + Math.round((amount * rate) / 100).toLocaleString("en-US")
    : "≈ $" + (amount / rate).toFixed(2);
export const disclaimer =
  "For education only. This is not a medical diagnosis or a substitute for advice from a qualified health professional.";
export function health(category, title, description = "") {
  return /health|medical|medicine|clinical|nutrition|diagnos|diabet|therapy|nursing|pharmacy|wellness|disease|treatment/i.test(
    [category, title, description].join(" "),
  );
}
export function describe(category, title, description, flag) {
  const clean = description.replaceAll(disclaimer, "").trim();
  return flag || health(category, title, description)
    ? clean + "\n\n" + disclaimer
    : clean;
}
export function httpsLink(value) {
  if (!value) return "";
  const url = new URL(value);
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.href.length > 2000
  )
    throw Error("Use a secure HTTPS link.");
  return url.href;
}
