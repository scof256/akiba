import { query } from "../../../lib/db";
import { verify, hosted } from "../../../lib/pesapal";
import { paymentMode, requireValue as check } from "../../../lib/ak-config";
import { refreshOrder } from "../../../lib/momo";
import { complete } from "../../../lib/payments";
import { signed } from "../../../lib/signature.mjs";
export const config = { api: { bodyParser: false } };
export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  try {
    const { flow } = req.query;
    check(hosted(), "Checkout unavailable.", 503);
    let data = req.query;
    if (flow === "webhook") {
      check(req.method === "POST", "POST required.", 405);
      const chunks = [];
      let n = 0;
      for await (const chunk of req) {
        n += chunk.length;
        check(n <= 16384, "Payload too large.", 413);
        chunks.push(chunk);
      }
      const raw = Buffer.concat(chunks);
      check(
        signed(
          raw,
          req.headers["x-akiba-signature"],
          process.env.PESAPAL_WEBHOOK_SECRET,
        ),
        "Invalid signature.",
        401,
      );
      data = JSON.parse(raw.toString());
    } else {
      // Native GET IPNs are unsigned hints. Only an authenticated provider read can move money.
      check(
        ["ipn", "return"].includes(flow) && req.method === "GET",
        "Unknown callback.",
        405,
      );
    }
    const id = String(data.OrderMerchantReference || ""),
      tracking = String(data.OrderTrackingId || "");
    const [p] = await query(
      "SELECT * FROM ak_pesapal WHERE id=$1 AND tracking=$2 AND mode=$3",
      id,
      tracking,
      paymentMode(),
    );
    check(p, "Unknown order.", 404);
    let target = "/library";
    if (p.currency === "USD") {
      const [intent] = await query("SELECT buyer FROM intents WHERE id=$1", id);
      check(intent, "Unknown checkout.", 404);
      const outcome = await verify(id, p.amount, "USD");
      if (outcome === "COMPLETED")
        await complete({
          metadata: { app: "akiba", buyer: intent.buyer, order: id },
          payment_status: "paid",
          amount_total: p.amount,
          payment_intent: "pesapal:" + tracking,
        });
      else target = "/checkout";
    } else {
      const [order] = await query(
        "SELECT * FROM ak_orders WHERE id=$1 AND mode=$2",
        id,
        p.mode,
      );
      check(order, "Unknown payment.", 404);
      if (order.status === "pending") await refreshOrder(order);
      else await verify(id, order.amount, "UGX");
      target = order.stage === "event" ? "/events/tickets/" + id : "/vault";
    }
    if (flow === "return") return res.redirect(303, target);
    return res.json({
      orderNotificationType: "IPNCHANGE",
      orderTrackingId: tracking,
      orderMerchantReference: id,
      status: 200,
    });
  } catch (e) {
    return res
      .status(e.http || 502)
      .json({ error: e.http ? e.message : "Unable to confirm payment." });
  }
}
