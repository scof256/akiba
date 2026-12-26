import { randomUUID } from "node:crypto";
import { query } from "./db";
import { canReview } from "./review";
import { requireValue as check } from "./ak-config";

export async function requestsFor(user, queue) {
  if (queue) {
    check(canReview(user), "Reviewer access required.", 403);
    return query(
      `SELECT s.id,s.subject,s.message,s.topic,s.created,m.email
      FROM ak_support_requests s JOIN members m ON m.id=s.owner
      WHERE s.answered IS NULL AND s.owner<>$1 ORDER BY s.created LIMIT 50`,
      user.id,
    );
  }
  return query(
    `SELECT id,topic,subject,message,created,reply,answered
    FROM ak_support_requests WHERE owner=$1 ORDER BY created DESC LIMIT 50`,
    user.id,
  );
}

function entry(value, limit) {
  check(
    typeof value === "string" &&
      value.trim() &&
      value.length <= limit &&
      !value.includes("\0"),
    "Enter a valid subject and message.",
  );
  return value.trim();
}

export async function supportAction(user, body) {
  check(user, "Sign in to request support.", 401);
  if (body.action === "reply") {
    check(canReview(user), "Reviewer access required.", 403);
    const [updated] = await query(
      `UPDATE ak_support_requests SET reply=$1, reviewer=$2, answered=$3
      WHERE id=$4 AND owner<>$2 AND answered IS NULL RETURNING id`,
      entry(body.reply, 3000),
      user.id,
      Date.now(),
      String(body.id),
    );
    check(updated, "This request is unavailable or already answered.", 409);
    return updated;
  }
  check(
    body.action === "create" &&
      [
        "Products",
        "Events",
        "Payments",
        "Premium",
        "Account",
        "Other",
      ].includes(body.topic),
    "Choose a support topic.",
  );
  const id = randomUUID();
  await query(
    "INSERT INTO ak_support_requests(id,owner,topic,subject,message,created) VALUES($1,$2,$3,$4,$5,$6)",
    id,
    user.id,
    body.topic,
    entry(body.subject, 120),
    entry(body.message, 3000),
    Date.now(),
  );
  return { id };
}
