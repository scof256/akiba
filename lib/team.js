import { query } from "./db";
// Access is checked against the current grant on every read or edit.
export const grants = "contacts c JOIN grants g ON g.contact=c.id";
export async function canEdit(member, product) {
  const [row] = await query(
    `SELECT p.owner FROM products p WHERE p.id=$1 AND NOT EXISTS(SELECT 1 FROM ak_runtime WHERE name='deleted:products:'||p.id) AND NOT EXISTS(SELECT 1 FROM ak_listings WHERE product=p.id) AND (p.owner=$2 OR EXISTS(SELECT 1 FROM ${grants} WHERE c.owner=p.owner AND g.member=$2 AND c.kind IN ('team','collaborators') AND c.role='editor'))`,
    product,
    member,
  );
  return row?.owner;
}
