// Next rewrites store pages before rendering. Use the known route for each
// view and retain only the parameters that page needs after authentication.
const paths = new Map();
for (const [prefix, views] of [
  [
    "",
    "dashboard premium wallet vault create review products customers payouts affiliates collaborators followers emails workflows wishlists settings profile charge widgets library",
  ],
  ["/dashboard", "sales churn audience piracy_reports"],
  ["/settings", "password team advanced social_connections payments"],
  ["/checkout", "discounts upsells"],
  ["/payouts", "taxes"],
]) {
  for (const view of views.split(" ")) paths.set(view, prefix + "/" + view);
}
const allowed = new Set([
  ...paths.values(),
  "/support",
  "/earn",
  "/earn?view=vendor",
  "/earn?view=affiliate",
  "/admin/categories",
  "/admin/packages",
  "/products/new",
  "/library?archived=1",
]);

export function storeReturnPath(path) {
  if (typeof path !== "string") return null;
  if (
    allowed.has(path) ||
    /^\/(products\/[a-f0-9-]{36}\/edit|library\/purchase\/[a-f0-9-]{36}|settings\/team\?invite=[a-f0-9-]{36})$/.test(
      path,
    )
  )
    return path;
  return null;
}

export function requestedPage(view, { id, invite, archived }) {
  if (view === "edit")
    return id === "new"
      ? "/products/new"
      : storeReturnPath("/products/" + id + "/edit");
  if (view === "library") {
    if (id) return storeReturnPath("/library/purchase/" + id);
    if (archived === "1") return "/library?archived=1";
  }
  if (view === "team" && invite)
    return storeReturnPath("/settings/team?invite=" + invite);
  return paths.get(view);
}
