import sharp from "sharp";
for (const [name, width] of [
  ["hero", 480],
  ["covers", 640],
]) {
  const path = "public/images/akiba-" + name;
  await sharp(path + ".webp")
    .resize({ width, withoutEnlargement: true })
    .webp({ quality: 65 })
    .toFile(path + "-mobile.webp");
}
