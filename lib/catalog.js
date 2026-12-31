import { query } from "./db";
import { randomUUID } from "node:crypto";
export const columns = `p.id,p.title,p.description,p.owner,p.price,p.published,p.created,
 coalesce(d.kind,'digital') as kind, coalesce(d.variants,'') as variants,coalesce(d.category,'') as category,
 d.cover,coalesce(aw.display_name,pr.name) as creator,ak.slug,ak.language,ak.store_key,aw.handle,aw.verified`;
export const catalog = `products p left join details d on d.product=p.id left join profiles pr on pr.owner=p.owner left join ak_listings ak on ak.product=p.id left join ak_wallets aw on aw.member=p.owner and ak.product is not null`;
export function cartId(req, res, user) {
  if (user && !user.guest) return user.id;
  if (/^guest-[a-f0-9-]{36}$/.test(req.cookies.cart || ""))
    return req.cookies.cart;
  const id = "guest-" + randomUUID();
  if (res)
    res.setHeader(
      "Set-Cookie",
      "cart=" +
        id +
        "; HttpOnly; Path=/; SameSite=Lax; Max-Age=2592000" +
        (process.env.VERCEL ? "; Secure" : ""),
    );
  return id;
}
export async function cartLines(req, user) {
  return query(
    `SELECT ${columns}, c.variant,c.qty,c.code,c.referrer,t.amount AS tier_amount,coalesce(dis.percent,0) as percent FROM ${catalog} JOIN cart c ON p.id=c.product LEFT JOIN ak_tiers t ON ak.product=t.product AND t.tier=c.variant LEFT JOIN discounts dis ON ak.product IS NULL AND dis.owner=p.owner AND dis.code=c.code WHERE c.cart_id=$1 AND p.published=1 ORDER BY p.id,c.variant`,
    cartId(req, null, user),
  );
}
export async function changeCart({ req, res, user, field, go, fail, action }) {
  const cart = cartId(req, res, user),
    id = field("id"),
    variant = field("variant");
  if (action === "coupon") {
    const code = field("code").toUpperCase();
    const lines = await query(
      "UPDATE cart SET code=$1 WHERE cart_id=$2 AND NOT EXISTS(SELECT 1 FROM ak_listings a WHERE a.product=cart.product) AND ($1='' OR product IN (SELECT p.id FROM products p JOIN discounts d ON d.owner=p.owner WHERE d.code=$1)) RETURNING product",
      code,
      cart,
    );
    if (!lines.length) return fail("No products match this discount.");
  } else if (action === "remove") {
    await query(
      "DELETE FROM cart WHERE cart_id=$1 AND product=$2 AND variant=$3",
      cart,
      id,
      variant,
    );
  } else {
    const [p] = await query(
      `SELECT ${columns} FROM ${catalog} WHERE p.id=$1 AND p.published=1`,
      id,
    );
    if (!p) return fail("Product unavailable", 400);
    const lines = await cartLines(req, user);
    if (
      action === "add" &&
      lines.length >= 20 &&
      !lines.some((x) => x.id === id && x.variant === variant)
    )
      return fail(
        "Your cart holds 20 items. Remove an item before adding another.",
      );
    if (p.slug) {
      // A UGX line represents one package. Its live price comes from ak_tiers.
      if (action !== "add" || (field("qty") && field("qty") !== "1"))
        return fail("Each package is sold separately.");
      const added = await query(
        "INSERT INTO cart(cart_id,product,variant,qty,code,referrer) SELECT $1,product,tier,1,'',$4 FROM ak_tiers WHERE product=$2 AND tier=$3 ON CONFLICT(cart_id,product,variant) DO UPDATE SET referrer=excluded.referrer RETURNING product",
        cart,
        id,
        variant,
        field("ref").slice(0, 24),
      );
      if (!added.length) return fail("Choose an available package.");
      return go("/checkout");
    }
    if (user?.id === p.owner) return fail("Product unavailable", 400);
    if (!p.variants.split("\n").includes(variant))
      return fail("Choose a valid version");
    const qty = Number(field("qty") || 1);
    if (
      !Number.isInteger(qty) ||
      qty < 1 ||
      qty > 99 ||
      (p.kind === "membership" && qty !== 1)
    )
      return fail("Invalid quantity");
    const existing = lines.filter((x) => !x.slug);
    if (existing.some((x) => x.owner !== p.owner))
      return fail("Check out the other creator’s items first.");
    if (
      existing.some(
        (x) =>
          x.id !== id && (p.kind === "membership" || x.kind === "membership"),
      )
    )
      return fail("Check out memberships separately.");
    if (action === "quantity")
      await query(
        "UPDATE cart SET qty=$4 WHERE cart_id=$1 AND product=$2 AND variant=$3",
        cart,
        id,
        variant,
        qty,
      );
    else
      await query(
        "INSERT INTO cart VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(cart_id,product,variant) DO UPDATE SET qty=$4,code=$5,referrer=$6",
        cart,
        id,
        variant,
        qty,
        field("code").toUpperCase(),
        field("ref"),
      );
  }
  return go("/checkout");
}
