import { verifyCallback } from "../../../../lib/kacyber";
import { refreshOrder } from "../../../../lib/momo";
import { query } from "../../../../lib/db";

export const config = { api: { bodyParser: false } };
export const maxDuration = 60;
export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return res.status(405).end();
  try {
    let length = 0;
    const chunks = [];
    for await (const chunk of req) {
      length += chunk.length;
      if (length > 65536) return res.status(413).end();
      chunks.push(chunk);
    }
    const { row, signedMobileOutcome } = await verifyCallback(
      Buffer.concat(chunks),
      req.headers["x-kacyber-signature"],
    );
    // Duplicate deliveries are safe. All fulfilment transactions conditionally
    // transition the original order from pending exactly once.
    if (row.status === "pending") {
      await refreshOrder(row, undefined, signedMobileOutcome);
      const [current] = await query(
        "SELECT coalesce((SELECT setting FROM ak_runtime WHERE name='sandbox-result:'||ak_orders.id),status) AS status FROM ak_orders WHERE id=$1",
        row.id,
      );
      if (!current || current.status === "pending")
        return res.status(503).end();
    }
    return res.status(204).end();
  } catch (error) {
    return res.status(error.http || 503).end();
  }
}
