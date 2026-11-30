// Renders the app icons and the splash from assets/*.svg into PNGs (webOS needs PNG: 80×80 icon, 130×130 largeIcon,
// 1920×1080 splash).
import { Resvg } from "@resvg/resvg-js";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

function render(svgPath, width, outPath) {
  const svg = readFileSync(svgPath, "utf8");
  const png = new Resvg(svg, { fitTo: { mode: "width", value: width }, background: "rgba(0,0,0,0)" })
    .render()
    .asPng();
  writeFileSync(outPath, png);
}

export async function renderIcons(outDir) {
  const icon = join(root, "assets/icon.svg");
  const splash = join(root, "assets/splash.svg");
  if (!existsSync(icon) || !existsSync(splash))
    throw new Error("assets/icon.svg and assets/splash.svg are required");
  render(icon, 80, join(outDir, "icon.png"));
  render(icon, 130, join(outDir, "largeIcon.png"));
  render(splash, 1920, join(outDir, "splash.png"));
}
