import { pdfDisposition } from "../../lib/download.mjs";
import { canEdit } from "../../lib/team";
import { member, query, guest } from "../../lib/db";
export const config = { api: { responseLimit: false } };
export default async function handler(req, res) {
  const user = (await member(req)) || (await guest(req));
  if (!user) return res.status(401).end();
  const [file] = await query(
    "SELECT f.*,p.title FROM files f JOIN products p ON f.product=p.id WHERE p.id=$1 AND (p.owner=$2 OR EXISTS(SELECT 1 FROM receipts r WHERE r.product=p.id AND r.buyer=$2 AND r.state='paid' AND r.archived<>2))",
    String(req.query.id),
    (await canEdit(user.id, String(req.query.id))) || user.id,
  );
  if (!file) return res.status(404).end();
  res.setHeader("Cache-Control", "private,no-store");
  res.setHeader("Content-Type", "application/octet-stream");
  res.setHeader(
    "Content-Disposition",
    /\.pdf$/i.test(file.name)
      ? pdfDisposition(file.title)
      : "attachment; filename*=UTF-8''" +
          encodeURIComponent(file.name).replaceAll("'", "%27"),
  );
  if (file.content.startsWith("asset:")) {
    const asset = file.content.slice(6);
    // Fetch bounded batches and send only original chunks, never previews.
    for (let part = 0; ; part += 4) {
      const chunks = await query(
        "SELECT content FROM ak_chunks WHERE asset=$1 AND part>=$2 ORDER BY part LIMIT 4",
        asset,
        part,
      );
      for (const chunk of chunks)
        res.write(Buffer.from(chunk.content, "base64"));
      if (chunks.length < 4 || res.destroyed) break;
    }
    return res.end();
  }
  res.end(Buffer.from(file.content, "base64"));
}
