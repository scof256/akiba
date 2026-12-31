import { pdfDisposition } from "../../../lib/download.mjs";
import { saveVerification } from "../../../lib/seller-settings";
import { manageProduct } from "../../../lib/product-management";
import { adminAction } from "../../../lib/admin";
import { staffAction } from "../../../lib/staff";
import {
  vendorAction,
  approvalMessage,
  productHistory,
  onHold,
  lockVendor,
} from "../../../lib/vendors";
import { supportAction } from "../../../lib/support";
import { setReferrals } from "../../../lib/referrals";
import { manageCard, savePackage, subscribe } from "../../../lib/promotions";
import { manageCategory } from "../../../lib/category-admin";
import { storeKey } from "../../../lib/categories";
import { review, importStatements } from "../../../lib/review";
import { cartId } from "../../../lib/catalog";
import { member, query, transaction } from "../../../lib/db";
import { device, getOrder, checkMode } from "../../../lib/vault";
import { authKit } from "../../../lib/workos";
import {
  hostedCheckout,
  paymentMode,
  requireValue as check,
} from "../../../lib/ak-config";
import {
  walletAction,
  createOrder,
  withCheckout,
  refreshOrder,
  reconcile,
} from "../../../lib/momo";
import { upload, publish, bytesFor } from "../../../lib/inventory";

export const config = {
  api: { bodyParser: { sizeLimit: "1600kb" }, responseLimit: false },
};
export const maxDuration = 60;

async function preview(req, res, id) {
  const [file] = await query(
    "SELECT d.category,a.store_key,a.preview,a.voice,f.pages,f.kind FROM ak_listings a JOIN products p ON a.product=p.id JOIN details d ON d.product=p.id JOIN ak_assets f ON f.id=a.preview WHERE a.product=$1 AND p.published=1",
    id,
  );
  check(file, "Not available.", 404);
  if (req.query.audio === "1" && file.voice) {
    res.setHeader("Content-Type", "application/octet-stream");
    return res.send(await bytesFor(file.voice));
  }
  const n = Number(req.query.page || 1);
  check(Number.isInteger(n) && n > 0 && n <= 3, "Unknown page.", 404);
  const [part] = await query(
    "SELECT content FROM ak_chunks WHERE asset=$1 AND part=$2",
    file.preview,
    storeKey(file.store_key || file.category) === "build" ? -4 : -n,
  );
  check(part, "Preview unavailable.", 404);
  res.setHeader("Content-Type", "image/webp");
  res.setHeader("Cache-Control", "public, max-age=300");
  return res.send(Buffer.from(part.content, "base64"));
}

async function deliver(req, res, row) {
  check(
    row.license && !row.revoked && row.status === "paid",
    "No active license.",
    403,
  );
  const deposit = row.stage === "deposit";
  const readOnly =
    deposit ||
    (storeKey(row.store_key || row.category) === "build" &&
      row.tier === "Basic");
  const asset = deposit ? row.preview : row.asset;
  if (readOnly)
    check(
      req.query.page && (!deposit || req.query.page === "1"),
      "Only the licensed viewer is available.",
      403,
    );
  let data = await bytesFor(asset);
  if (row.kind === "pdf" || readOnly) {
    const { stamp, viewPage } = await import("../../../lib/documents");
    data = await stamp(data, row);
    if (readOnly) {
      res.setHeader("Content-Type", "image/webp");
      return res.send(await viewPage(data, Number(req.query.page)));
    }
  }
  res.setHeader("Content-Type", "application/octet-stream");
  res.setHeader(
    "Content-Disposition",
    row.kind === "pdf"
      ? pdfDisposition(row.title)
      : 'attachment; filename="' + row.filename + '"',
  );
  for (let i = 0; i < data.length; i += 262144)
    res.write(data.subarray(i, i + 262144));
  res.end();
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "private,no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  try {
    const { action } = req.query;
    if (action === "reconcile") {
      check(
        process.env.CRON_SECRET &&
          req.headers.authorization === "Bearer " + process.env.CRON_SECRET,
        "Unauthorized.",
        401,
      );
      if (req.method === "POST") await importStatements(req.body?.entries);
      else check(req.method === "GET", "Method not allowed.", 405);
      return res.json(await reconcile());
    }
    const get = ["preview", "file", "status"].includes(action);
    check(req.method === (get ? "GET" : "POST"), "Method not allowed.", 405);
    const id = String(req.query.id || "");
    if (action === "preview") return await preview(req, res, id);
    const body = req.body || {};
    if (!get) {
      check(
        req.headers["content-type"]?.split(";")[0] === "application/json" &&
          (!req.headers.origin ||
            new URL(req.headers.origin).host === req.headers.host),
        "Invalid request.",
        403,
      );
    }
    const user = await member(req);
    if (action === "password-link") {
      check(user, "Sign in first.", 401);
      // Only the session owner's verified address. Never expose the reset token.
      const [slot] = await query(
        `INSERT INTO ak_runtime(name,setting) VALUES($1,$2)
        ON CONFLICT(name) DO UPDATE SET setting=excluded.setting
        WHERE CAST(ak_runtime.setting AS bigint)<$3 RETURNING name`,
        "password-link:" + user.id,
        String(Date.now()),
        Date.now() - 60000,
      );
      check(slot, "Wait a minute before requesting another email.", 429);
      try {
        await authKit().createPasswordReset({ email: user.email });
      } catch {
        check(
          false,
          "Could not request the email. Try again in a minute.",
          502,
        );
      }
      return res.json({ ok: true });
    }
    if (action === "seller-settings")
      return res.json(await saveVerification(user, body));
    if (action === "manage-product")
      return res.json(await manageProduct(user, body));
    if (action === "admin") return res.json(await adminAction(user, body));
    if (action === "staff") return res.json(await staffAction(user, body));
    if (action === "vendor") return res.json(await vendorAction(user, body));
    if (
      ["upload", "publish", "visibility", "referrals"].includes(action) ||
      (action === "premium" && body.action === "subscribe")
    ) {
      check(user, "Sign in first.", 401);
      check(
        action === "upload" ? user.roles.includes("vendor") : user.canSell,
        approvalMessage,
        403,
      );
    }
    if (action === "support") return res.json(await supportAction(user, body));
    if (action === "referrals") return res.json(await setReferrals(user, body));
    if (action === "packages") return res.json(await savePackage(user, body));
    if (action === "categories")
      return res.json(await manageCategory(user, body));
    if (action === "review") return res.json(await review(user, body));
    if (["wallet", "upload", "publish", "visibility"].includes(action)) {
      check(user, "Sign in to continue.", 401);
      // Private draft files and cover images do not initiate payments.
      if (action === "upload") {
        const [blocked] = await query(
          "SELECT 1 FROM ak_wallets WHERE member=$1 AND suspended=1",
          user.id,
        );
        check(!blocked, "Uploads are paused for this account.", 403);
        return res.json(await upload(user.id, body));
      }
      if (action === "wallet") {
        await checkMode();
        return res.json(await walletAction(user.id, body));
      }
      // A preview takes no payment. KaCyberPay can collect product payments
      // before wallet setup. Legacy collection still requires a wallet.
      const paused = paymentMode() === "disabled";
      if (action === "publish") {
        if (!paused) await checkMode();
        return res.json(await publish(user.id, body));
      }
      if (action === "visibility") {
        if (body.publish === true) {
          if (!paused) await checkMode();
          const [wallet] = await query(
            "SELECT suspended FROM ak_wallets WHERE member=$1",
            user.id,
          );
          check(
            !wallet?.suspended && (paused || hostedCheckout() || wallet),
            "Connect an active wallet first.",
            403,
          );
        }
        await transaction(async (run) => {
          check(await lockVendor(run, user.id), approvalMessage, 403);
          check(
            !(await onHold(run, "products", String(body.id))),
            "This listing is under review.",
            403,
          );
          const changed = await run(
            "UPDATE products SET published=$1 WHERE owner=$2 AND id=$3 AND id IN (SELECT product FROM ak_listings WHERE preview<>'') AND NOT EXISTS(SELECT 1 FROM ak_orders o JOIN ak_disputes d ON d.order_id=o.id WHERE o.product=$3 AND d.status='upheld') RETURNING id",
            body.publish === true ? 1 : 0,
            user.id,
            String(body.id),
          );
          check(changed.length, "Product unavailable.", 404);
          await productHistory(
            run,
            String(body.id),
            user.id,
            body.publish === true ? "publish" : "hide",
          );
        });
        return res.json({ ok: true });
      }
    }
    const browser = device(req, res);
    if (action === "premium") {
      check(user, "Sign in to manage promotions.", 401);
      if (body.action === "subscribe") {
        const result = await subscribe(user, body, browser);
        return res.json(
          body.provider === "momo"
            ? await withCheckout(result, user, browser, body.amount)
            : result,
        );
      }
      const [row] = await query(
        "SELECT * FROM ak_promotions WHERE id=$1 AND owner=$2",
        String(body.id),
        user.id,
      );
      check(row, "Subscription unavailable.", 404);
      if (row.provider === "stripe")
        return res.json(await manageCard(user, row, body.action));
      check(["status", "simulate"].includes(body.action), "Unknown action.");
      const [order] = await query(
        "SELECT * FROM ak_orders WHERE id=$1 AND stage='promotion' AND owner=$2",
        row.id,
        user.id,
      );
      check(order, "Payment unavailable.", 404);
      if (body.action === "simulate")
        check(
          paymentMode() === "local" && order.mode === "local",
          "Simulation unavailable.",
          403,
        );
      await refreshOrder(
        order,
        body.action === "simulate"
          ? body.approve === true
            ? "COMPLETED"
            : "FAILED"
          : undefined,
      );
      const [result] = await query(
        "SELECT status FROM ak_promotions WHERE id=$1",
        row.id,
      );
      return res.json(result);
    }
    if (action === "resume-checkout") {
      await checkMode();
      check(
        typeof body.id === "string" &&
          Number.isSafeInteger(body.amount) &&
          body.amount > 0,
        "Invalid order.",
      );
      return res.json(
        await withCheckout({ id: body.id }, user, browser, body.amount),
      );
    }
    if (action === "checkout") {
      await checkMode();
      const order = await createOrder({
        user,
        browser,
        body,
        cart: cartId(req, null, user),
      });
      return res
        .status(202)
        .json(
          await withCheckout(
            { id: order.id, mode: paymentMode() },
            user,
            browser,
            body.amount,
            body.method ?? "hosted",
          ),
        );
    }
    if (["file", "status", "simulate", "dispute"].includes(action)) {
      const row = await getOrder(user, browser, id);
      if (action === "dispute") {
        const reason = String(body.reason || "")
          .trim()
          .slice(0, 1000);
        check(
          row.status === "paid" && reason,
          "Describe the issue with your purchase.",
        );
        await query(
          "INSERT INTO ak_disputes(order_id,reason,created) VALUES($1,$2,$3) ON CONFLICT DO NOTHING",
          row.parent || row.id,
          reason,
          Date.now(),
        );
        return res.json({ ok: true });
      }
      if (action === "file") return await deliver(req, res, row);
      if (action === "simulate")
        check(
          paymentMode() === "local" && row.mode === "local",
          "Simulation unavailable.",
          403,
        );
      await refreshOrder(
        row,
        action === "simulate"
          ? body.approve === true
            ? "COMPLETED"
            : "FAILED"
          : undefined,
      );
      const current = await getOrder(user, browser, id);
      return res.json({ status: current.status, mode: current.mode, id });
    }
    return res.status(404).end();
  } catch (e) {
    if (res.headersSent) return res.end();
    if (!e.http)
      console.error("AKIBA request failed", req.query.action, e.code || e.name);
    return res.status(e.http || 500).json({
      error: e.http
        ? e.message
        : "Unable to complete this request. Check your connection and try again.",
    });
  }
}
