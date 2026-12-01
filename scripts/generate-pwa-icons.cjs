// Rasterize the existing Office vector, keeping the mark inside the maskable safe zone.
const fs = require("node:fs/promises");
const path = require("node:path");
const sharp = require("sharp");
async function main() {
  const logo = await fs.readFile(path.join(__dirname, "../public/icon.svg"), "utf8");
  const mark = logo.match(/<path[^>]+\/><circle[^>]+\/>/)?.[0];
  if (!mark) throw new Error("Office logo mark not found in public/icon.svg");
  const tile = (maskable = false) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">${maskable ? '<rect width="64" height="64" fill="#1E90FF"/>' : '<rect width="64" height="64" rx="15" fill="#1E90FF"/>'}<g transform="translate(8 8) scale(.75)">${mark}</g></svg>`);
  const output = path.join(__dirname, "../public/icons");
  await fs.mkdir(output, { recursive: true });
  for (const [name, size, maskable] of [["icon-192.png", 192, false], ["icon-512.png", 512, false], ["icon-maskable-512.png", 512, true], ["apple-touch-icon.png", 180, false]]) await sharp(tile(maskable)).resize(size, size).png().toFile(path.join(output, name));
  await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">${mark}</svg>`)).resize(96, 96).png().toFile(path.join(output, "badge-96.png"));
  await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">${mark}</svg>`)).resize(72, 72).png().toFile(path.join(output, "badge-72.png"));
  const images = await Promise.all([16, 32, 48].map((size) => sharp(tile()).resize(size, size).png().toBuffer()));
  const header = Buffer.alloc(6 + 16 * images.length);
  header.writeUInt16LE(1, 2); header.writeUInt16LE(images.length, 4);
  let offset = header.length;
  images.forEach((buffer, i) => {
    const at = 6 + i * 16;
    header[at] = header[at + 1] = [16, 32, 48][i];
    header.writeUInt16LE(1, at + 4); header.writeUInt16LE(32, at + 6);
    header.writeUInt32LE(buffer.length, at + 8); header.writeUInt32LE(offset, at + 12);
    offset += buffer.length;
  });
  await fs.writeFile(path.join(output, "../favicon.ico"), Buffer.concat([header, ...images]));
  console.log("Generated Office icons (192, 512, maskable, Apple 180, badge 96) and favicon.");
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
