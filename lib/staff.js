import { effectiveAccess, ownerEmail } from "./superadmin";
import { randomUUID } from "node:crypto";
import { query, transaction } from "./db";
import { requireValue as check } from "./ak-config";
import { can, keys, rolesFrom } from "./permissions";

const fields = `m.id,m.email,a.superadmin,a.admin,a.vendors,a.support,a.payments,a.catalog,
 coalesce(a.version,0) AS version,
 NOT EXISTS(SELECT 1 FROM ak_runtime WHERE name='hold:vendors:'||m.id) AND EXISTS(SELECT 1 FROM ak_vendor_applications v WHERE v.member=m.id AND v.state='approved') AS vendor`;
const accounts = `members m LEFT JOIN ak_staff_access a ON a.member=m.id AND a.identity_id=m.workos_id`;
const verified = "m.workos_id IS NOT NULL AND m.workos_id<>''";
function describe(row) {
  return {
    id: row.id,
    email: row.email,
    version: row.version,
    staff: rolesFrom(effectiveAccess(row)),
    vendor: !!row.vendor,
  };
}

export async function rolePage(user, target, page) {
  check(can(user, "roles"), "Superadmin access required.", 403);
  const [selected] = target
    ? await query(
        `SELECT ${fields} FROM ${accounts} WHERE ${verified} AND m.id=$1`,
        target,
      )
    : [];
  if (target && !selected) return null;
  const rows = await query(
    `SELECT ${fields} FROM ${accounts} WHERE ${verified}
 ORDER BY CASE WHEN m.id=$2 THEN 0 WHEN a.admin+a.vendors+a.support+a.payments+a.catalog>0 THEN 1 ELSE 2 END,lower(m.email),m.id LIMIT 21 OFFSET $1`,
    page * 20,
    user.id,
  );
  const history = await query(
    `SELECT l.id,l.before_roles,l.after_roles,l.reason,l.created,u.email AS actor,m.email AS target
 FROM ak_staff_log l JOIN members m ON m.id=l.target LEFT JOIN members u ON u.id=l.actor
 WHERE ($1='' OR l.target=$1) ORDER BY l.created DESC,l.id DESC LIMIT 20`,
    target,
  );
  return {
    selected: selected ? describe(selected) : null,
    people: rows.slice(0, 20).map(describe),
    more: rows.length > 20,
    history,
    page,
  };
}

export async function staffAction(user, body) {
  check(user, "Sign in first.", 401);
  check(can(user, "roles"), "Superadmin access required.", 403);
  if (body.action === "find") {
    check(
      typeof body.email === "string" && body.email.trim().length <= 254,
      "Enter the account email.",
    );
    const rows = await query(
      `SELECT m.id FROM members m WHERE ${verified} AND lower(m.email)=$1 LIMIT 2`,
      body.email.trim().toLowerCase(),
    );
    check(
      rows.length === 1,
      "No unique verified account found. Ask the user to complete registration first.",
      404,
    );
    return { id: rows[0].id };
  }
  const { id, roles, version, email } = body;
  check(
    body.action === "set" &&
      typeof id === "string" &&
      typeof email === "string" &&
      Number.isSafeInteger(version) &&
      version >= 0,
    "Choose a user and refresh the page.",
  );
  check(user.id !== id, "Your own access cannot be changed here.", 403);
  check(
    Array.isArray(roles) &&
      roles.length <= keys.length &&
      roles.every((k) => keys.includes(k)) &&
      new Set(roles).size === roles.length &&
      (!roles.includes("admin") || roles.length === 1),
    "Choose only the listed roles. Administrator includes all staff tools.",
  );
  const reason = typeof body.reason === "string" ? body.reason.trim() : "";
  check(
    reason.length >= 3 && reason.length <= 300 && !reason.includes("\0"),
    "Enter a reason of 3–300 characters.",
  );
  return transaction(async (run) => {
    // Lock the grantor and verify the same identity again at the point of change.
    const configured = ownerEmail();
    const [root] =
      configured === ""
        ? await run(
            `UPDATE ak_staff_access SET version=version WHERE member=$1 AND superadmin=1
           AND identity_id=(SELECT workos_id FROM members WHERE id=$1 AND email=$2) RETURNING member`,
            user.id,
            user.email,
          )
        : await run(
            `UPDATE members SET email=email WHERE id=$1 AND email=$2 AND email=$3
           AND workos_id<>'' RETURNING id`,
            user.id,
            user.email,
            configured,
          );
    check(root, "Superadmin access required.", 403);
    const [target] = await run(
      `SELECT ${fields},m.workos_id FROM ${accounts} WHERE ${verified} AND m.id=$1 AND m.email=$2`,
      id,
      email,
    );
    check(
      target &&
        target.version === version &&
        !effectiveAccess(target).superadmin,
      "Account or roles changed. Refresh and try again.",
      409,
    );
    const before = rolesFrom(effectiveAccess(target)),
      after = keys.filter((k) => roles.includes(k));
    check(
      before.join() !== after.join(),
      "Select a different role or remove the current roles.",
    );
    const flags = keys.map((k) => Number(after.includes(k)));
    const [saved] =
      version === 0
        ? await run(
            "INSERT INTO ak_staff_access(member,identity_id,admin,vendors,support,payments,catalog) VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING RETURNING version",
            id,
            target.workos_id,
            ...flags,
          )
        : await run(
            "UPDATE ak_staff_access SET admin=$3,vendors=$4,support=$5,payments=$6,catalog=$7,version=version+1 WHERE member=$1 AND identity_id=$2 AND version=$8 AND (superadmin=0 OR $9=1) RETURNING version",
            id,
            target.workos_id,
            ...flags,
            version,
            Number(!!configured),
          );
    check(saved, "Access changed. Refresh and try again.", 409);
    await run(
      "INSERT INTO ak_staff_log(id,actor,target,before_roles,after_roles,reason,created) VALUES($1,$2,$3,$4,$5,$6,$7)",
      randomUUID(),
      user.id,
      id,
      before.join(","),
      after.join(","),
      reason,
      Date.now(),
    );
    return { id, version: saved.version, staff: after };
  });
}
