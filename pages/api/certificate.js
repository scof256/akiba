import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import QRCode from "qrcode";
import { certificate } from "../../lib/courses";
export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "GET") return res.status(405).end();
  const cert = await certificate(req.query.code);
  if (!cert) return res.status(404).end();
  // Keep certificate identifiers on the marketplace until the vanity domain is connected.
  const origin =
    process.env.AKIBA_CERTIFICATE_ORIGIN === "https://akiba.app"
      ? "https://akiba.app"
      : "https://akiba.agents256.com";
  const url = origin + "/verify/" + cert.code;
  const pdf = await PDFDocument.create(),
    page = pdf.addPage([842, 595]);
  pdf.setSubject(url);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold),
    regular = await pdf.embedFont(StandardFonts.Helvetica);
  const green = rgb(0.05, 0.25, 0.18),
    gold = rgb(0.83, 0.42, 0.06);
  page.drawRectangle({
    x: 22,
    y: 22,
    width: 798,
    height: 551,
    borderColor: green,
    borderWidth: 3,
  });
  function text(value, y, size, font = regular, color = green) {
    const line = Array.from(value, (c) =>
      font.getCharacterSet().includes(c.codePointAt(0)) ? c : "?",
    ).join("");
    size = Math.min(size, 730 / font.widthOfTextAtSize(line, 1));
    page.drawText(line, {
      x: (842 - font.widthOfTextAtSize(line, size)) / 2,
      y,
      size,
      font,
      color,
    });
  }
  text("AKIBA", 513, 23, bold, gold);
  text("Certificate of completion", 454, 38, bold);
  text("Awarded to", 407, 15);
  text(cert.learner, 348, 33, bold);
  text(cert.title, 294, 25);
  text(
    "Score " +
      cert.score +
      "%   /   Issued " +
      new Date(Number(cert.issued)).toISOString().slice(0, 10),
    247,
    15,
  );
  const qr = await pdf.embedPng(
    await QRCode.toBuffer(url, { width: 480, margin: 3 }),
  );
  page.drawImage(qr, { x: 346, y: 81, width: 150, height: 150 });
  text(url, 57, 12);
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader(
    "Content-Disposition",
    'attachment; filename="AKIBA-' + cert.code + '.pdf"',
  );
  res.send(Buffer.from(await pdf.save()));
}
