import { transaction } from "./db";
import { requireValue as check } from "./ak-config";
import {
  approvalMessage,
  lockDraftOwner,
  lockVendor,
  onHold,
  productHistory,
} from "./vendors";

// The caller holds the seller and product locks, in that order. Keep the product,
// receipts, files and orders together so a removal never revokes paid access.
export async function changeListing(
  run,
  product,
  actor,
  action,
  admin = false,
) {
  const { id, published } = product;
  const key = "deleted:products:" + id;
  const [removed] = await run(
    "SELECT setting FROM ak_runtime WHERE name=$1",
    key,
  );
  if (action === "restore") {
    check(removed, "This product is no longer in Deleted.", 409);
    check(
      admin || removed.setting === "vendor",
      "Only an administrator can restore this product.",
      403,
    );
    await run("DELETE FROM ak_runtime WHERE name=$1", key);
  } else {
    check(!removed, "This product has already been deleted.", 409);
    if (action === "delete") {
      await run(
        "INSERT INTO ak_runtime(name,setting) VALUES($1,$2)",
        key,
        admin ? "admin" : "vendor",
      );
    } else {
      check(
        action === "unpublish" && published,
        "This product is already private.",
        409,
      );
    }
  }
  // A restore never republishes, even if the product was previously public.
  await run("UPDATE products SET published=0 WHERE id=$1", id);
  await productHistory(run, id, actor, action);
}

async function editListing(run, id, actor, { title, description, prices }) {
  check(
    typeof title === "string" &&
      title.trim() &&
      title.trim().length <= 150 &&
      !title.includes("\0"),
    "Enter a title of up to 150 characters.",
  );
  check(
    typeof description === "string" &&
      description.length <= 4000 &&
      !description.includes("\0"),
    "Enter a description of up to 4,000 characters.",
  );
  const tiers = await run(
    `SELECT t.tier FROM ak_tiers t JOIN ak_listings l ON t.product=l.product
     WHERE t.product=$1 AND l.preview<>'' AND NOT EXISTS(
       SELECT 1 FROM ak_orders o JOIN ak_disputes d ON d.order_id=o.id WHERE o.product=$1 AND d.status='upheld'
     ) ORDER BY t.amount`,
    id,
  );
  check(tiers.length, "This listing cannot be edited here.", 409);
  check(
    Array.isArray(prices) &&
      prices.length === tiers.length &&
      tiers.every(({ tier }, i) => {
        const price = prices[i];
        return (
          price?.tier === tier &&
          Number.isInteger(price.amount) &&
          price.amount >= 1000 &&
          price.amount <= 100000000 &&
          (!i || price.amount > prices[i - 1].amount)
        );
      }),
    "Enter increasing whole prices from UGX 1,000 to 100,000,000 for all packages.",
  );
  await run(
    "UPDATE products SET title=$1,description=$2,price=$3 WHERE id=$4 AND owner=$5",
    title.trim(),
    description.trim(),
    prices[0].amount,
    id,
    actor,
  );
  for (const price of prices) {
    await run(
      "UPDATE ak_tiers SET amount=$1 WHERE product=$2 AND tier=$3",
      price.amount,
      id,
      price.tier,
    );
  }
  await productHistory(run, id, actor, "edit");
}

export async function manageProduct(user, body) {
  check(user, "Sign in first.", 401);
  check(user.roles.includes("vendor"), "Vendor access required.", 403);
  const { id, action } = body;
  check(
    typeof id === "string" && /^[a-zA-Z0-9_-]{1,120}$/.test(id),
    "Choose a product.",
  );
  check(
    ["delete", "restore", "unpublish", "edit"].includes(action),
    "Choose a product action.",
  );
  return transaction(async (run) => {
    if (action === "edit")
      check(
        user.canSell && (await lockVendor(run, user.id)),
        approvalMessage,
        403,
      );
    else
      check(
        await lockDraftOwner(run, user.id),
        "Your seller access is on hold.",
        403,
      );
    const [product] = await run(
      "UPDATE products SET published=published WHERE id=$1 AND owner=$2 RETURNING id,published",
      id,
      user.id,
    );
    check(product, "Product unavailable.", 404);
    if (action === "edit") {
      check(
        !(await onHold(run, "products", id)),
        "This product is unavailable for editing.",
        403,
      );
      await editListing(run, id, user.id, body);
    } else {
      const [hold] = await run(
        "SELECT 1 FROM ak_runtime WHERE name=$1",
        "hold:products:" + id,
      );
      check(!hold, "This product is under review.", 403);
      await changeListing(run, product, user.id, action);
    }
    return { ok: true };
  });
}
