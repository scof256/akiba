import { randomUUID } from "node:crypto";
import { query, digest } from "./db";
import { authCookie } from "./workos";
import { masked } from "./uganda";
import {
  hostedCheckout,
  paymentMode,
  requireValue as check,
} from "./ak-config";

export function device(req, res) {
  let token = req.cookies.ak_device;
  if (!/^[a-f0-9-]{36}$/.test(token || "")) {
    token = randomUUID();
    res.setHeader("Set-Cookie", authCookie("ak_device", token, 30 * 86400));
  }
  return digest(token);
}

export async function walletFor(user) {
  if (!user) return null;
  const [w] = await query(
    "SELECT handle,phone,network,display_name,verified,suspended FROM ak_wallets WHERE member=$1",
    user.id,
  );
  return w ? { ...w, phone: masked(w.phone) } : null;
}

export async function walletData(user) {
  const wallet = await walletFor(user);
  const products = user.canSell
    ? await query(
        "SELECT p.id,p.title,p.published,a.slug,p.price FROM products p JOIN ak_listings a ON a.product=p.id WHERE p.owner=$1 AND a.preview<>'' AND NOT EXISTS(SELECT 1 FROM ak_runtime WHERE name='deleted:products:'||p.id) ORDER BY p.created DESC",
        user.id,
      )
    : [];
  if (!wallet) {
    const [totals] = await query(
      "SELECT coalesce(sum(t.amount),0) AS amount FROM ak_transfers t JOIN ak_orders o ON o.id=t.order_id JOIN ak_licenses l ON l.order_id=o.id WHERE t.member=$1 AND t.role='creator' AND t.status='held' AND o.network='kacyber' AND o.mode=$2 AND l.revoked=0",
      user.id,
      paymentMode(),
    );
    return { wallet: null, products, heldAmount: Number(totals.amount) };
  }
  const transfers = await query(
    "SELECT t.role,t.amount,t.status,t.due,t.updated,t.order_id,o.network AS channel,coalesce(e.title,p.title) AS title,o.stage,o.mode FROM ak_transfers t JOIN ak_orders o ON o.id=t.order_id LEFT JOIN products p ON p.id=o.product LEFT JOIN ak_events e ON e.id=o.product WHERE t.member=$1 AND t.status<>'cancelled' ORDER BY o.paid DESC",
    user.id,
  );
  return { wallet, transfers, products };
}
export async function vaultData(user, browser) {
  return query(
    "SELECT o.id,o.tier,o.amount,o.total,o.stage,o.created,CASE WHEN o.buyer=o.owner THEN 1 ELSE 0 END AS own_product,coalesce((SELECT setting FROM ak_runtime WHERE name='sandbox-result:'||o.id),o.status) AS status,(SELECT setting FROM ak_runtime WHERE name='collection:'||o.id) AS method,(SELECT status FROM ak_disputes WHERE order_id=coalesce(o.parent,o.id)) AS dispute,o.mode,o.network,p.title,p.id AS product,l.id AS license,l.revoked,a.filename,a.pages,a.kind,d.category,(SELECT b.id FROM ak_orders b WHERE b.parent=o.id AND b.status<>'failed') AS remainder FROM ak_orders o JOIN products p ON p.id=o.product JOIN details d ON d.product=o.product JOIN ak_assets a ON a.id=o.asset LEFT JOIN ak_licenses l ON l.order_id=o.id WHERE o.stage<>'event' AND (o.buyer=$1 OR (o.buyer IS NULL AND o.browser=$2)) ORDER BY o.created DESC",
    user?.id || null,
    browser,
  );
}

export async function getOrder(user, browser, id) {
  const [row] = await query(
    "SELECT o.*,(SELECT setting FROM ak_runtime WHERE name='sandbox-result:'||o.id) AS test_result,p.title,d.category,s.store_key,l.id AS license,l.revoked,a.kind,a.filename,s.preview FROM ak_orders o JOIN products p ON p.id=o.product JOIN details d ON d.product=p.id JOIN ak_listings s ON s.product=o.product JOIN ak_assets a ON a.id=o.asset LEFT JOIN ak_licenses l ON l.order_id=o.id WHERE o.stage<>'event' AND o.id=$1 AND (o.buyer=$2 OR (o.buyer IS NULL AND o.browser=$3))",
    id,
    user?.id || null,
    browser,
  );
  check(row, "Order unavailable.", 404);
  return row.test_result ? { ...row, status: row.test_result } : row;
}
export async function checkMode(run = query) {
  const mode = paymentMode();
  check(mode !== "disabled", "Mobile Money is not configured.", 503);
  if (hostedCheckout()) {
    // A code deployment may reach a database before its private table.
    try {
      await run("SELECT session_id FROM ak_kacyber_sessions LIMIT 0");
    } catch (error) {
      if (error.code !== "42P01") throw error;
      check(
        false,
        "KaCyberPay setup is incomplete. Please try again later.",
        503,
      );
    }
  }
  await run(
    "INSERT INTO ak_runtime VALUES('mode',$1) ON CONFLICT DO NOTHING",
    mode,
  );
  const [bound] = await run("SELECT setting FROM ak_runtime WHERE name='mode'");
  check(
    bound.setting === mode,
    "Use a separate database for each Mobile Money environment.",
    409,
  );
}
