// Renders the app icons and the splash into the PNGs webOS needs (80×80 icon, 130×130 largeIcon, 1920×1080 splash).
// Source of truth: assets/icon.png (512×512, opaque) and assets/splash.svg, which places the icon through
// `href="icon.png"`; both are rasterised with resvg, the icon embedded as a data URI.
import { Resvg } from "@resvg/resvg-js";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const ICON = join(root, "assets/icon.png");
const SPLASH = join(root, "assets/splash.svg");

function iconDataUri() {
  return "data:image/png;base64," + readFileSync(ICON).toString("base64");
}

function rasterise(svg, width, outPath) {
  const png = new Resvg(svg, { fitTo: { mode: "width", value: width }, background: "rgba(0,0,0,0)" })
    .render()
    .asPng();
  writeFileSync(outPath, png);
}

/** The icon scaled to `size`×`size` px. */
export function renderIcon(size, outPath) {
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 512 512" ` +
    `width="512" height="512"><image width="512" height="512" xlink:href="${iconDataUri()}"/></svg>`;
  rasterise(svg, size, outPath);
}

export async function renderIcons(outDir) {
  if (!existsSync(ICON) || !existsSync(SPLASH))
    throw new Error("assets/icon.png and assets/splash.svg are required");
  renderIcon(80, join(outDir, "icon.png"));
  renderIcon(130, join(outDir, "largeIcon.png"));
  const splash = readFileSync(SPLASH, "utf8").replace(/href="icon\.png"/g, `href="${iconDataUri()}"`);
  rasterise(splash, 1920, join(outDir, "splash.png"));
}

// `node scripts/icons.mjs` refreshes assets/icon-160.png (the Homebrew Channel / README icon, served from the repo).
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  renderIcon(160, join(root, "assets/icon-160.png"));
}
