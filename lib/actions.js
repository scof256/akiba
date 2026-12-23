import { courseData } from "./courses";
import { describe } from "./commerce.mjs";
import { activeCategory } from "./category-data";
import { kindLabels } from "./categories";
import { queueMessage, sendQueued, configured } from "./mail";
import { canEdit } from "./team";
import { randomUUID } from "node:crypto";
import { query, transaction } from "./db";
import { revokeOthers } from "./sessions";

export const validEmail = (s) => /^\S+@\S+\.\S+$/.test(s) && s.length <= 254;
function safeLink(url) {
  try {
    return ["https:", "http:"].includes(new URL(url).protocol);
  } catch {
    return false;
  }
}
async function save({ user, field, go, fail }) {
  const id = field("id") || randomUUID(),
    price = Math.round(Number(field("price")) * 100);
  const kind = field("kind") || "digital",
    category = field("category"),
    variants = field("variants")
      .replaceAll("\r", "")
      .split("\n")
      .map((x) => x.trim())
      .filter(Boolean);
  if (
    !field("title") ||
    !field("body") ||
    !field("price") ||
    !Number.isInteger(price) ||
    price < 0 ||
    price > 99999999 ||
    (kind === "membership" && !price)
  )
    return fail("Invalid product or price");
  if (
    !Object.hasOwn(kindLabels, kind) ||
    (field("cover") && !safeLink(field("cover")))
  )
    return fail("Invalid product details");
  const owner = field("id") ? await canEdit(user.id, id) : user.id;
  if (!owner) return fail("Forbidden", 403);
  let course;
  if (kind === "course") {
    try {
      course = courseData(field("course"), !!field("published"));
    } catch {
      return fail(
        "Add ten lessons with HTTPS media, a question and three distinct answers before publishing.",
      );
    }
  }
  const saved = await transaction(async (run) => {
    if (category && !(await activeCategory(category, run))) return null;
    const rows = await run(
      "INSERT INTO products VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT(id) DO UPDATE SET title=$3,description=$4,price=$5,body=$6,published=$7 WHERE products.owner=$2 RETURNING id",
      id,
      owner,
      field("title"),
      describe(category, field("title"), field("description"), field("health")),
      price,
      field("body"),
      field("published") ? 1 : 0,
      Date.now(),
    );
    if (!rows.length) return false;
    const [sold] = await run(
      "SELECT 1 FROM receipts WHERE product=$1 AND state='paid' LIMIT 1",
      id,
    );
    if (course && (!sold || field("published")))
      await run(
        "INSERT INTO ak_courses VALUES($1,$2) ON CONFLICT(product) DO UPDATE SET content=$2",
        id,
        JSON.stringify(course),
      );
    else if (!sold) await run("DELETE FROM ak_courses WHERE product=$1", id);
    await run(
      "INSERT INTO details VALUES($1,$2,$3,$4,$5) ON CONFLICT(product) DO UPDATE SET kind=$2,category=$3,variants=$4,cover=$5",
      id,
      kind,
      category,
      [...new Set(variants)].join("\n"),
      field("cover"),
    );
    return true;
  });
  if (saved === null) return fail("Choose an active category.");
  if (!saved) return fail("Forbidden", 403);
  return go("/products");
}
export async function accountAction(ctx) {
  const { user, field, action, go, fail, req } = ctx,
    owner = user.id,
    id = field("id");
  const owns = async (product, usdOnly = false) =>
    (
      await query(
        "SELECT id FROM products WHERE owner=$1 AND id=$2" +
          (usdOnly ? " AND id NOT IN (SELECT product FROM ak_listings)" : ""),
        owner,
        product,
      )
    ).length;
  switch (action) {
    case "save":
      return save(ctx);

    case "upload": {
      if (!(await canEdit(owner, id))) return fail("Unknown product", 404);
      const content = field("content");
      if (
        !content ||
        Buffer.byteLength(content, "base64") > 2097152 ||
        !field("name")
      )
        return fail("Choose a file up to 2 MB");
      await query(
        "INSERT INTO files VALUES($1,$2,$3) ON CONFLICT(product) DO UPDATE SET name=$2,content=$3",
        id,
        field("name").slice(0, 180),
        content,
      );
      return go("/products/" + id + "/edit");
    }
    case "archive":
    case "unarchive":
    case "delete":
      await query(
        "UPDATE receipts SET archived=$1 WHERE buyer=$2 AND id=$3",
        action === "archive" ? 1 : action === "delete" ? 2 : 0,
        owner,
        id,
      );
      return go("/library");
    case "wishlist":
      if (field("remove"))
        await query(
          "DELETE FROM saved WHERE member=$1 AND product=$2",
          owner,
          id,
        );
      else
        await query(
          "INSERT INTO saved SELECT $1,id FROM products WHERE id=$2 AND published=1 ON CONFLICT DO NOTHING",
          owner,
          id,
        );
      if (req.headers.accept === "application/json")
        return ctx.res.status(204).end();
      return go("/wishlists");
    case "follow":
      if (field("remove"))
        await query(
          "DELETE FROM follows WHERE owner=$1 AND member=$2",
          id,
          owner,
        );
      else if (owner !== id)
        await query(
          "INSERT INTO follows SELECT id,$1,$2 FROM members WHERE id=$3 ON CONFLICT DO NOTHING",
          owner,
          Date.now(),
          id,
        );
      if (field("remove"))
        await query(
          "DELETE FROM mail_preferences WHERE member=$1 AND owner=$2",
          owner,
          id,
        );
      else if (field("optIn"))
        await query(
          "INSERT INTO mail_preferences VALUES($1,$2,$3) ON CONFLICT DO NOTHING",
          id,
          owner,
          randomUUID(),
        );
      return go("/creator/" + id);
    case "profile": {
      if (
        (field("website") && !safeLink(field("website"))) ||
        (field("social") && !safeLink(field("social")))
      )
        return fail("Enter a full website address");
      await query(
        "INSERT INTO profiles VALUES($1,$2,$3,$4,$5) ON CONFLICT(owner) DO UPDATE SET name=$2,bio=$3,website=$4,social=$5",
        owner,
        field("name"),
        field("bio"),
        field("website"),
        field("social"),
      );
      return go("/profile");
    }
    case "revoke":
      if (!(await revokeOthers(req, owner)))
        return fail(
          "Other devices were signed out locally. WorkOS could not revoke every session.",
          502,
        );
      return go("/settings/advanced");
    case "discount": {
      const code = field("code").toUpperCase(),
        rate = Number(field("percent"));
      if (field("remove"))
        await query(
          "DELETE FROM discounts WHERE owner=$1 AND code=$2",
          owner,
          code,
        );
      else if (
        /^[A-Z0-9_-]{1,40}$/.test(code) &&
        Number.isInteger(rate) &&
        rate > 0 &&
        rate <= 100
      )
        await query(
          "INSERT INTO discounts VALUES($1,$2,$3) ON CONFLICT(owner,code) DO UPDATE SET percent=$3",
          owner,
          code,
          rate,
        );
      else return fail("Enter a code and a discount from 1 to 100");
      return go("/checkout/discounts");
    }
    case "upsell": {
      if (field("remove"))
        await query(
          "DELETE FROM upsells WHERE owner=$1 AND product=$2",
          owner,
          id,
        );
      else if (
        id !== field("offer") &&
        (await owns(id, true)) &&
        (await owns(field("offer"), true))
      )
        await query(
          "INSERT INTO upsells VALUES($1,$2,$3) ON CONFLICT(product) DO UPDATE SET offer=$3",
          owner,
          id,
          field("offer"),
        );
      else return fail("Choose two different products");
      return go("/checkout/upsells");
    }
    case "join": {
      const rows = await query(
        "INSERT INTO grants SELECT id,$1 FROM contacts WHERE id=$2 AND email=$3 AND kind IN ('team','collaborators') AND owner<>$1 ON CONFLICT DO NOTHING RETURNING contact",
        owner,
        id,
        user.email,
      );
      if (!rows.length)
        return fail("Invitation unavailable or already accepted");
      return go("/products");
    }
    case "contact": {
      const kind = field("kind"),
        email = field("email").toLowerCase();
      if (!["affiliates", "collaborators", "team"].includes(kind))
        return fail("Invalid list");
      if (field("remove")) {
        await query(
          "DELETE FROM grants WHERE contact IN (SELECT id FROM contacts WHERE owner=$1 AND id=$2)",
          owner,
          id,
        );
        await query("DELETE FROM contacts WHERE owner=$1 AND id=$2", owner, id);
      } else if (validEmail(email))
        await query(
          "INSERT INTO contacts VALUES($1,$2,$3,$4,$5) ON CONFLICT(owner,kind,email) DO UPDATE SET role=$5",
          randomUUID(),
          owner,
          kind,
          email,
          kind === "affiliates"
            ? field("role")
            : field("role") === "editor"
              ? "editor"
              : "viewer",
        );
      else return fail("Invalid email");
      return go(kind === "team" ? "/settings/team" : "/" + kind);
    }
    case "deliver": {
      if (!(await sendQueued(owner)))
        return fail(
          "Email delivery unavailable. Check Resend settings and retry.",
          503,
        );
      return go("/emails");
    }
    case "message": {
      const kind = field("kind");
      if (!["emails", "workflows"].includes(kind))
        return fail("Invalid message type");
      if (field("remove"))
        await query("DELETE FROM messages WHERE id=$1 AND owner=$2", id, owner);
      else {
        const mid = randomUUID();
        if (!field("subject") || !field("body"))
          return fail("Enter a subject and message");
        await query(
          "INSERT INTO messages VALUES($1,$2,$3,$4,$5,$6)",
          mid,
          owner,
          kind,
          field("subject"),
          field("body"),
          Date.now(),
        );
        if (kind === "emails")
          await query(
            "INSERT INTO inbox SELECT $1,member,CAST($2 AS BIGINT) FROM follows WHERE owner=$3 UNION SELECT $1,r.buyer,$2 FROM receipts r JOIN products p ON p.id=r.product WHERE p.owner=$3 AND r.state='paid'",
            mid,
            Date.now(),
            owner,
          );
        if (kind === "emails" && field("mail") && configured())
          await queueMessage(mid, owner);
      }
      return go("/" + kind);
    }
    case "report":
      if (!safeLink(field("url")) || !(await owns(id)))
        return fail("Choose a product and a valid URL");
      await query(
        "INSERT INTO reports VALUES($1,$2,$3,$4,$5)",
        randomUUID(),
        owner,
        id,
        field("url"),
        Date.now(),
      );
      return go("/dashboard/piracy_reports");
    default:
      return fail("Unknown action", 404);
  }
}
