import { approvalMessage } from "../../lib/vendors";
import { logout } from "../../lib/sessions";
import { randomUUID } from "node:crypto";
import { accountAction, validEmail } from "../../lib/actions";
import { paymentAction } from "../../lib/payments";
import { changeCart } from "../../lib/catalog";
export const config = { api: { bodyParser: { sizeLimit: "3mb" } } };
import { query, member, digest, guest } from "../../lib/db";

export default async function handler(req, res) {
  const { action } = req.query;
  const cartResponse =
    req.headers["x-akiba-cart"] === "1" &&
    ["add", "remove", "quantity", "coupon", "buy", "pay"].includes(action);
  const fail = (msg, status = 400) =>
    cartResponse
      ? res.status(status).json({ error: msg })
      : res.status(status).send(msg);
  const go = (url) =>
    cartResponse ? res.json({ destination: url }) : res.redirect(303, url);
  if (action !== "complete") {
    if (req.method !== "POST") return fail("POST required", 405);
    if (
      req.headers.origin &&
      new URL(req.headers.origin).host !== req.headers.host
    )
      return fail("Invalid origin", 403);
  }
  if (action === "logout") return logout(req, res);
  if (
    ["login", "signup", "password", "passkey", "recover", "reset"].includes(
      action,
    )
  )
    return fail("Use WorkOS sign-in at /login", 410);
  const user = await member(req);
  const field = (k) =>
    typeof req.body?.[k] === "string" ? req.body[k].trim() : "";
  const ctx = { req, res, action, user, field, go, fail };
  if (["add", "quantity", "coupon", "remove"].includes(action))
    return changeCart(ctx);
  const email = field("email").toLowerCase();
  if (
    !user &&
    ["buy", "pay", "complete", "archive", "unarchive", "delete"].includes(
      action,
    )
  ) {
    let visitor = await guest(req);
    if (action === "pay" || action === "buy") {
      if (!validEmail(email)) return fail("Enter a valid email address");
      if (visitor && visitor.email !== email)
        return fail("Sign in or use the email from your previous purchase");
      if (!visitor) {
        const token = randomUUID();
        visitor = { id: randomUUID(), email, guest: true };
        await query(
          "INSERT INTO guests VALUES($1,$2,$3,$4)",
          visitor.id,
          email,
          digest(token),
          Date.now() + 2592000000,
        );
        res.setHeader(
          "Set-Cookie",
          "guest=" +
            token +
            "; HttpOnly; SameSite=Lax; Path=/; Max-Age=2592000" +
            (process.env.VERCEL ? "; Secure" : ""),
        );
      }
    }
    if (!visitor) return go("/login");
    ctx.user = visitor;
    return ["buy", "pay", "complete"].includes(action)
      ? paymentAction(ctx)
      : accountAction(ctx);
  }
  if (action === "subscribe") {
    if (!validEmail(email)) return fail("Enter a valid email");
    await query(
      "INSERT INTO subscribers VALUES($1) ON CONFLICT DO NOTHING",
      email,
    );
    return res.send("Subscribed");
  }
  if (!user) return go("/login");
  if (
    !user.canSell &&
    !(
      action === "save" &&
      user.roles.includes("vendor") &&
      !field("published") &&
      field("saveDraft") === "1"
    ) &&
    [
      "profile",
      "connect",
      "save",
      "upload",
      "discount",
      "upsell",
      "contact",
      "message",
      "deliver",
    ].includes(action)
  )
    return fail(approvalMessage, 403);
  if (
    ["buy", "pay", "connect", "complete", "portal", "refund"].includes(action)
  )
    return paymentAction(ctx);
  return accountAction(ctx);
}
