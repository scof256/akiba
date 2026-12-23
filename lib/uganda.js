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
export function split(amount, referred, marketplace = referred) {
  const creator =
    amount - Math.round((amount * (marketplace || referred ? 20 : 10)) / 100);
  const affiliate = referred ? Math.floor((amount * 10) / 100) : 0;
  return { creator, affiliate, platform: amount - creator - affiliate };
}
export const sharePath = (handle, slug) => "/@" + handle + "/" + slug;
