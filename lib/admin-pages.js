import { can } from "./permissions";

// One navigation and server authorization map for the back office.
export const sections = [
  ["overview", "Overview", "staff", "Workspace"],
  ["users", "Users", "admin", "Workspace"],
  ["vendors", "Vendor applications", "vendors", "Workspace"],
  ["products", "Products", "vendors", "Catalogue"],
  ["courses", "Scholar courses", "vendors", "Catalogue"],
  ["events", "Events", "vendors", "Catalogue"],
  ["support", "Support inbox", "support", "Workspace"],
  ["categories", "Categories", "catalog", "Catalogue"],
  ["packages", "Premium packages", "catalog", "Catalogue"],
  ["purchases", "Purchases", "payments", "Finance"],
  ["payouts", "Payouts", "payments", "Finance"],
  ["sales", "Sales reports", "payments", "Finance"],
  ["review", "Payment reviews", "payments", "Finance"],
  ["roles", "User roles", "roles", "Administration"],
  ["settings", "Settings", "admin", "Administration"],
  ["activity", "Activity log", "admin", "Administration"],
];
export function visibleSections(user) {
  return sections.filter(([, , scope]) =>
    scope === "staff" ? user?.staff?.length : can(user, scope),
  );
}
export function adminUrl(key, id) {
  const base =
    key === "overview"
      ? "/admin"
      : key === "review"
        ? "/review"
        : key === "support"
          ? "/support?queue=1"
          : "/admin/" + key;
  return id ? base + "/" + encodeURIComponent(id) : base;
}
export const statusFilters = {
  products: ["published", "unpublished", "blocked", "deleted"],
  events: ["published", "draft", "paused", "cancelled", "blocked"],
  users: ["approved", "pending", "suspended", "unverified", "rejected"],
  purchases: [
    "paid",
    "pending",
    "failed",
    "refunded",
    "refunding",
    "review",
    "cancelled",
  ],
  payouts: ["held", "queued", "processing", "paid", "failed", "cancelled"],
};
