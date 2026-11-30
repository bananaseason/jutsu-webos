// Packs dist/app + dist/service into an .ipk with ares-package and writes the Homebrew Channel manifest.
// Usage: node scripts/package.mjs   (run scripts/build.mjs first; `npm run package` does both)
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dist = join(root, "dist");
const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
const appinfo = JSON.parse(readFileSync(join(dist, "app/appinfo.json"), "utf8"));

for (const f of readdirSync(dist))
  if (/\.ipk(\.old)?$|manifest\.json$|^apps\.json$/.test(f)) rmSync(join(dist, f));
execFileSync(
  join(root, "node_modules/.bin/ares-package"),
  ["--no-minify", "-o", dist, join(dist, "app"), join(dist, "service")],
  { stdio: "inherit" },
);
const ipk = readdirSync(dist).find((f) => f.endsWith(".ipk"));
if (!ipk) throw new Error("ares-package produced no .ipk");
const bytes = readFileSync(join(dist, ipk));
const sha256 = createHash("sha256").update(bytes).digest("hex");
const repo = "https://github.com/kleinpimmel/jutsu-webos";
const iconUri = "https://raw.githubusercontent.com/kleinpimmel/jutsu-webos/main/assets/icon-160.png";
const manifest = {
  id: appinfo.id,
  version: appinfo.version,
  type: "web",
  title: appinfo.title,
  appDescription: appinfo.appDescription,
  iconUri,
  sourceUrl: repo,
  rootRequired: false,
  ipkUrl: `${repo}/releases/download/v${pkg.version}/${ipk}`,
  ipkHash: { sha256 },
};
// webosbrew convention: <id>.manifest.json next to the .ipk in the release
const manifestName = `${appinfo.id}.manifest.json`;
writeFileSync(join(dist, manifestName), JSON.stringify(manifest, null, 2) + "\n");
// A self-hosted Homebrew Channel repository (Settings → Extra repositories): the same shape as
// https://repo.webosbrew.org/api/apps.json, one package, its manifest embedded.
const index = {
  paging: { page: 1, count: 1, maxPage: 1, itemsTotal: 1, prevUrl: null, nextUrl: null },
  packages: [
    {
      id: appinfo.id,
      title: appinfo.title,
      iconUri,
      manifestUrl: `${repo}/releases/latest/download/${manifestName}`,
      manifest,
      category: "multimedia",
      pool: "main",
      shortDescription: "Аниме с jut.su на LG webOS: продолжить, очередь, поиск голосом, пропуск опенингов",
      description:
        "Unofficial jut.su client for LG webOS TVs (webOS 4.x+). Sign in with your own jut.su account (QR from the phone), continue watching, the «На очереди» queue, new episodes, catalogue, voice search, skip opening/ending, autoplay, progress synced to jut.su. Source: " +
        repo,
    },
  ],
};
writeFileSync(join(dist, "apps.json"), JSON.stringify(index, null, 2) + "\n");
console.log(`${ipk} (${bytes.length} bytes) sha256 ${sha256}`);
