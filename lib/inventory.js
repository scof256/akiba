import { approvalMessage, onHold, lockVendor, productHistory } from "./vendors";
import { productCheckout } from "./product-checkout";
import { writeReferrals } from "./referrals";
import { activeCategory } from "./category-data";
import { randomUUID } from "node:crypto";
import { query, transaction } from "./db";
import {
  hostedCheckout,
  allowedStores,
  paymentMode,
  requireValue as check,
} from "./ak-config";
import { kindLabels, storeKey } from "./categories";
import { chunkBytes, tiers, languages, sharePath } from "./uganda";

export async function bytesFor(asset) {
  const chunks = await query(
    "SELECT content FROM ak_chunks WHERE asset=$1 AND part>=0 ORDER BY part",
    asset,
  );
  return Buffer.concat(chunks.map((c) => Buffer.from(c.content, "base64")));
}
export async function upload(member, body) {
  const { action, id, part } = body;
  if (action === "begin") {
    const { bytes, kind } = body;
    check(
      ["pdf", "zip", "voice", "image", "audio", "cover"].includes(kind) &&
        Number.isInteger(bytes) &&
        bytes > 0 &&
        bytes <=
          (kind === "voice" ? 2 : kind === "cover" ? 10 : 100) * chunkBytes,
      "Use a supported file up to 100 MiB.",
    );
    const asset = randomUUID();
    const filename = String(body.name || "download")
      .replace(/[^\w .-]/g, "_")
      .slice(-135);
    await query(
      "INSERT INTO ak_assets(id,owner,filename,bytes,kind,created) VALUES($1,$2,$3,$4,$5,$6)",
      asset,
      member,
      filename,
      bytes,
      kind,
      Date.now(),
    );
    return { asset };
  }
  const [file] = await query(
    "SELECT * FROM ak_assets WHERE owner=$1 AND id=$2 AND ready=0",
    member,
    String(id),
  );
  check(file, "Upload unavailable.", 404);
  if (action === "part") {
    const expected = Math.min(chunkBytes, file.bytes - part * chunkBytes);
    check(
      Number.isInteger(part) &&
        part >= 0 &&
        expected > 0 &&
        typeof body.data === "string" &&
        Buffer.from(body.data, "base64").length === expected,
      "Invalid chunk.",
    );
    await query(
      "INSERT INTO ak_chunks VALUES($1,$2,$3) ON CONFLICT DO NOTHING",
      id,
      part,
      body.data,
    );
    return { ok: true };
  }
  check(action === "finish", "Unknown upload step.");
  const bytes = await bytesFor(id);
  check(bytes.length === file.bytes, "Incomplete upload.");
  let pages = null,
    images = [];
  if (file.kind === "pdf") {
    check(
      bytes.subarray(0, 5).toString() === "%PDF-",
      "Choose a PDF document.",
    );
    try {
      ({ pages, images } = await (await import("./documents")).previews(bytes));
    } catch {
      check(false, "Unable to render this PDF. Try an unlocked PDF.");
    }
  }
  if (file.kind === "zip")
    check(
      bytes.subarray(0, 4).toString("hex") === "504b0304",
      "Use a ZIP archive.",
    );
  if (file.kind === "voice" || file.kind === "audio") {
    const { parseBuffer } = await import("music-metadata");
    const metadata = await parseBuffer(bytes, undefined, {
      duration: true,
    }).catch(() => null);
    check(
      metadata?.format.codec &&
        !metadata.format.hasVideo &&
        (file.kind !== "voice" || metadata.format.duration <= 60),
      "Choose audio in a supported format. Voice introductions must be under 60 seconds.",
    );
  }
  if (file.kind === "image" || file.kind === "cover") {
    const { default: sharp } = await import("sharp");
    const cover = file.kind === "cover";
    try {
      const image = sharp(bytes, { limitInputPixels: 40000000 }).rotate();
      if (cover) {
        const { format } = await image.metadata();
        if (!["jpeg", "png", "webp"].includes(format)) throw Error();
        image.resize({
          width: 1200,
          height: 1200,
          fit: "inside",
          withoutEnlargement: true,
        });
      } else image.resize({ width: 500, withoutEnlargement: true }).blur(5);
      images = [await image.webp().toBuffer()];
    } catch {
      check(
        false,
        "Choose a valid JPG, PNG or WebP image up to 40 megapixels.",
      );
    }
  }
  const blurred =
    file.kind === "pdf"
      ? await (
          await import("sharp")
        )
          .default(images[0])
          .resize({ width: 260 })
          .blur(10)
          .webp()
          .toBuffer()
      : null;
  await transaction(async (run) => {
    if (file.kind === "cover")
      await run("DELETE FROM ak_chunks WHERE asset=$1 AND part>=0", id);
    if (blurred)
      await run(
        "INSERT INTO ak_chunks VALUES($1,-4,$2)",
        id,
        blurred.toString("base64"),
      );
    for (const [i, image] of images.entries())
      await run(
        "INSERT INTO ak_chunks VALUES($1,$2,$3)",
        id,
        -i - 1,
        image.toString("base64"),
      );
    await run("UPDATE ak_assets SET ready=1,pages=$1 WHERE id=$2", pages, id);
  });
  return { asset: id, pages };
}

export async function validCover(path, member, product) {
  if (!path) return true;
  if (!/^\/api\/product-cover\?id=[a-f0-9-]{36}$/.test(path))
    return URL.canParse(path) && new URL(path).protocol === "https:";
  const [asset] = await query(
    `SELECT 1 FROM ak_assets a WHERE a.id=$1 AND a.kind='cover' AND a.ready=1
    AND (a.owner=$2 OR EXISTS (SELECT 1 FROM details WHERE product=$3 AND cover=$4))`,
    path.split("=")[1],
    member,
    product || "",
    path,
  );
  return !!asset;
}

export async function publish(member, body) {
  const [wallet] = await query(
    "SELECT handle,suspended FROM ak_wallets WHERE member=$1",
    member,
  );
  check(!wallet?.suspended, "Publishing is paused for this account.", 403);
  check(
    wallet || hostedCheckout() || paymentMode() === "disabled",
    "Connect your wallet before publishing.",
    403,
  );
  const kind = body.kind ?? "digital";
  check(
    (body.currency === undefined || body.currency === "UGX") &&
      typeof kind === "string" &&
      Object.hasOwn(kindLabels, kind) &&
      kind !== "membership",
    "Choose UGX for a one-time Mobile Money purchase.",
  );
  const title = String(body.title || "").trim(),
    path = String(body.category),
    category = body.store ?? storeKey(path),
    language = String(body.language);
  check(
    title &&
      title.length <= 150 &&
      languages.includes(language) &&
      allowedStores().includes(category) &&
      (await activeCategory(category)) &&
      (await activeCategory(path)),
    "Check the title, language and store.",
  );
  const build = category === "build",
    options = body.options;
  check(
    Array.isArray(options) && options.length === (build ? 3 : 1),
    "Complete all packages.",
  );
  const cover = String(body.cover || "").trim();
  check(
    await validCover(cover, member, body.draftId),
    "Choose a cover image from this device or use an HTTPS link.",
  );
  const file = async (asset) =>
    (
      await query(
        "SELECT * FROM ak_assets WHERE id=$1 AND owner=$2 AND ready=1",
        String(asset),
        member,
      )
    )[0];
  const assets = [];
  for (const [i, opt] of options.entries()) {
    const media = await file(opt.asset);
    check(
      media &&
        media.kind !== "voice" &&
        media.kind !== "cover" &&
        (!(category === "scholar" || (build && !i)) || media.kind === "pdf"),
      "Upload the required file. Scholar and Basic plans require PDF.",
    );
    if (build && i > 0)
      check(
        media.kind === "zip" || (i === 1 && media.kind === "pdf"),
        "Provide a Standard PDF or ZIP and a Premium ZIP.",
      );
    check(
      Number.isInteger(opt.price) &&
        opt.price >= 1000 &&
        opt.price <= 100000000 &&
        (!i || opt.price > options[i - 1].price),
      "Use whole shillings from UGX 1,000 to 100,000,000 in increasing order.",
    );
    assets.push(media);
  }
  if (body.voice)
    check(
      (await file(body.voice))?.kind === "voice",
      "Invalid voice introduction.",
    );
  check(!body.draftId || typeof body.draftId === "string", "Invalid draft.");
  const id = body.draftId || randomUUID();
  const slug =
    (title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .slice(0, 60)
      .replace(/^-|-$/g, "") || category) +
    "-" +
    id.slice(0, 8);
  const checkout = await transaction(async (run) => {
    check(await lockVendor(run, member), approvalMessage, 403);
    check(
      !(await onHold(run, "products", id)),
      "This listing is under review.",
      403,
    );
    if (body.draftId) {
      const updated = await run(
        "UPDATE products SET title=$1,description=$2,price=$3,published=1 WHERE id=$4 AND owner=$5 AND published=0 AND id IN (SELECT product FROM ak_listings WHERE preview='') RETURNING id",
        title,
        String(body.description || "").slice(0, 4000),
        options[0].price,
        id,
        member,
      );
      check(updated.length, "Draft unavailable.", 403);
      await run("DELETE FROM ak_tiers WHERE product=$1", id);
    } else
      await run(
        "INSERT INTO products VALUES($1,$2,$3,$4,$5,$6,1,$7)",
        id,
        member,
        title,
        String(body.description || "").slice(0, 4000),
        options[0].price,
        "",
        Date.now(),
      );
    await run(
      "INSERT INTO details VALUES($1,$2,$3,'',$4) ON CONFLICT(product) DO UPDATE SET kind=$2,category=$3,cover=$4",
      id,
      kind,
      path,
      cover,
    );
    await run(
      "INSERT INTO ak_listings(product,slug,language,voice,preview,installments,site,store_key) VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT(product) DO UPDATE SET slug=$2,language=$3,voice=$4,preview=$5,installments=$6,site=$7,store_key=$8",
      id,
      slug,
      language,
      body.voice || null,
      assets[0].id,
      Number(build && !!body.installments),
      String(body.site || "").slice(0, 150),
      category,
    );
    if (typeof body.referrals === "boolean")
      await writeReferrals(run, id, body.referrals);
    for (const [i, opt] of options.entries()) {
      const [label, terms] = build
        ? tiers[i]
        : ["Full access", assets[i].filename];
      await run(
        "INSERT INTO ak_tiers VALUES($1,$2,$3,$4,$5)",
        id,
        label,
        terms,
        opt.price,
        assets[i].id,
      );
    }
    await productHistory(run, id, member, "publish");
    return productCheckout(member, id, run);
  });
  return { id, path: sharePath(wallet?.handle, slug, id), checkout };
}
