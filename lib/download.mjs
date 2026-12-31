// Use the published title, never the upload name, for a buyer's PDF.
// Keep a quoted ASCII fallback for older browsers and the offline vault.
export function pdfDisposition(title) {
  const clean = title
    .normalize("NFKC")
    .replace(/[\p{Cc}\p{Cf}<>:"/\\|?*]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/(?:\.pdf)+$/i, "");
  const stem = Array.from(clean)
    .slice(0, 60)
    .join("")
    .replace(/^[. ]+|[. ]+$/g, "");
  const name = (stem || "Book") + ".pdf";
  const ascii = stem
    .normalize("NFD")
    .replace(/[^\x20-\x7e]/g, "")
    .trim();
  const utf8 = encodeURIComponent(name).replace(
    /['()*]/g,
    (ch) => "%" + ch.charCodeAt(0).toString(16).toUpperCase(),
  );
  return `attachment; filename="${ascii || "Book"}.pdf"; filename*=UTF-8''${utf8}`;
}
