/**
 * Rasterises the Benna brand SVGs into the PNGs the site ships.
 *
 *   node scripts/build-brand.mjs
 *
 * `public/brand/*.svg` are the design sources. The lockup sets both
 * wordmarks as live text in system faces, so it can't be shipped as an SVG
 * — anywhere those fonts are missing it would fall back to something else
 * entirely. Rendering it here, once, on a machine that has them, is what
 * makes the logo the same everywhere.
 */
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const BRAND = path.join(ROOT, "public/brand");
const APP = path.join(ROOT, "src/app");

const CREAM = "#F7EFE1";
const TEAL = "#12707A";

const logo = await readFile(path.join(BRAND, "benna-logo.svg"));
const mark = await readFile(path.join(BRAND, "benna-mark.svg"));

/** 400dpi keeps the curves clean before the downscale to the target width. */
const render = (svg, width) => sharp(svg, { density: 400 }).resize({ width });

const written = [];
const write = async (pipeline, file) => {
  written.push(await pipeline.png().toFile(file));
};

await mkdir(BRAND, { recursive: true });

// Full lockup, transparent — sits on light and dark surfaces alike.
await write(render(logo, 1600), path.join(BRAND, "benna-logo.png"));
await write(render(logo, 800), path.join(BRAND, "benna-logo@800.png"));

// Full lockup on the brand cream — decks, print, anywhere needing a plate.
await write(
  render(logo, 1600).flatten({ background: CREAM }),
  path.join(BRAND, "benna-logo-cream.png"),
);

// Square mark.
for (const size of [512, 192]) {
  await write(render(mark, size), path.join(BRAND, `benna-mark-${size}.png`));
}

// Next.js file-convention icons.
await write(render(mark, 512), path.join(APP, "icon.png"));
await write(
  render(mark, 180).flatten({ background: TEAL }),
  path.join(APP, "apple-icon.png"),
);

// Open Graph card: the lockup centred on cream at the 1200x630 standard.
const og = await render(logo, 520).png().toBuffer();
await write(
  sharp({
    create: { width: 1200, height: 630, channels: 4, background: CREAM },
  }).composite([{ input: og, gravity: "centre" }]),
  path.join(BRAND, "benna-og.png"),
);

// favicon.ico — a bare ICO container wrapping one 64x64 PNG. sharp has no
// .ico encoder, and the format has allowed embedded PNGs since Vista, so
// hand-writing the 22-byte header beats pulling in a dependency for it.
const icon = await render(mark, 64).png().toBuffer();
const header = Buffer.alloc(22);
header.writeUInt16LE(0, 0); // reserved
header.writeUInt16LE(1, 2); // type: icon
header.writeUInt16LE(1, 4); // image count
header.writeUInt8(64, 6); // width
header.writeUInt8(64, 7); // height
header.writeUInt8(0, 8); // palette size (0 = truecolour)
header.writeUInt8(0, 9); // reserved
header.writeUInt16LE(1, 10); // colour planes
header.writeUInt16LE(32, 12); // bits per pixel
header.writeUInt32LE(icon.length, 14);
header.writeUInt32LE(header.length, 18); // offset to the image data
await writeFile(path.join(APP, "favicon.ico"), Buffer.concat([header, icon]));

for (const out of written) {
  console.log(`${out.width}x${out.height}\t${out.size} bytes`);
}
console.log(
  `64x64\t${header.length + icon.length} bytes\tfavicon.ico (${createHash("md5").update(icon).digest("hex").slice(0, 8)})`,
);
