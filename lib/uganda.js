export const networks = { mtn: "MTN MoMo", airtel: "Airtel Money" };
export const languages = [
  "English",
  "Luganda",
  "Runyankole",
  "Kiswahili",
  "Acholi",
  "Ateso",
  "Other",
];
export const tiers = [
  ["Basic", "View-only PDF plan", 80000],
  ["Standard", "Printable PDF, BOQ and site license", 250000],
  ["Premium", "Complete CAD package and 30-minute consultation", 650000],
];
export const chunkBytes = 1024 * 1024;
export function phoneNumber(value) {
  const digits = String(value ?? "")
    .replace(/[ +()-]/g, "")
    .replace(/^(?:256|0)?(7\d{8})$/, "256$1");
  return /^2567\d{8}$/.test(digits) ? digits : null;
}
export const masked = (phone) =>
  "+" + phone.slice(0, 5) + "••••" + phone.slice(-3);
export const depositFor = (amount) => Math.round((amount * 30) / 100);
export function split(amount, referred) {
  const creator = Math.floor((amount * 80) / 100);
  const affiliate = referred ? Math.floor((amount * 10) / 100) : 0;
  return { creator, affiliate, platform: amount - creator - affiliate };
}
export const sharePath = (handle, slug, id) =>
  handle ? "/@" + handle + "/" + slug : "/l/" + id;

// Offer both payment types even when the merchant only uses hosted sessions.
export function checkoutChoices(direct) {
  return [
    ...(direct.includes("mtn") ? ["mtn", "airtel"] : ["hosted_momo"]),
    direct.includes("card") ? "card" : "hosted_card",
  ];
}
export const mobileMethod = (method) => method === "mtn" || method === "airtel";
export function collectionError(method, phone, amount, name) {
  if (!mobileMethod(method)) return "";
  if (!Number.isSafeInteger(amount) || amount < 500 || amount > 5000000)
    return "Direct Mobile Money accepts UGX 500 to 5,000,000. Choose another method.";
  if (!name || name.trim().length < 2 || /[\r\n]/.test(name))
    return "Enter a name with at least two characters.";
  const prefix = method === "mtn" ? /^2567[678]/ : /^2567[045]/;
  if (!phone || !prefix.test(phone))
    return (
      "Enter a valid " + networks[method] + " number or change payment method."
    );
  return "";
}

// Carry only the package selection. The server always retrieves the current price.
export function purchasePath(id, tier, ref, fromCart = false) {
  const params = new URLSearchParams({ id, tier });
  if (ref) params.set("ref", ref);
  if (fromCart) params.set("from", "cart");
  return "/checkout?" + params;
}
