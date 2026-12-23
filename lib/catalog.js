import { query } from "./db";
import { randomUUID } from "node:crypto";
export const columns = `p.id,p.title,p.description,p.owner,p.price,p.published,p.created,
 coalesce(d.kind,'digital') as kind, coalesce(d.variants,'') as variants,coalesce(d.category,'') as category,
 d.cover,coalesce(aw.display_name,pr.name) as creator,ak.slug,ak.language,ak.store_key,aw.handle,aw.verified,trust.kyc,trust.kacita`;
export const catalog = `products p left join ak_trust trust on trust.member=p.owner left join details d on d.product=p.id left join profiles pr on pr.owner=p.owner left join ak_listings ak on ak.product=p.id left join ak_wallets aw on aw.member=p.owner and ak.product is not null`;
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
    `SELECT ${columns}, c.variant,c.qty,c.code,c.referrer,CASE c.code WHEN 'AKIBA20' THEN 20 WHEN 'SUMMIT50' THEN 50 ELSE coalesce(dis.percent,0) END as percent FROM ${catalog} JOIN cart c ON p.id=c.product LEFT JOIN discounts dis ON dis.owner=p.owner AND dis.code=c.code WHERE c.cart_id=$1 AND p.published=1 ORDER BY p.id,c.variant`,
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
      "UPDATE cart SET code=$1 WHERE cart_id=$2 AND ($1 IN ('','AKIBA20','SUMMIT50') OR product IN (SELECT p.id FROM products p JOIN discounts d ON d.owner=p.owner WHERE d.code=$1)) RETURNING product",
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
    if (!p || p.slug || user?.id === p.owner)
      return fail("Product unavailable", 400);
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
    const existing = await cartLines(req, user);
    if (existing.some((x) => x.owner !== p.owner))
      return fail("Check out the other creator’s items first.");
    if (
      existing.some(
        (x) =>
          x.id !== id && (p.kind === "membership" || x.kind === "membership"),
      )
    )
      return fail("Check out memberships separately.");
    if (existing.length >= 20 && action === "add")
      return fail("Cart limit reached");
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
