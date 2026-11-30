// Builds dist/app (web app) and dist/service (JS service) for webOS 4.x+.
// Usage: node scripts/build.mjs [--dev]   (--dev: no minify, inline sourcemaps)
import { build } from "esbuild";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { renderIcons } from "./icons.mjs";
import { bundleService } from "./service-bundle.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dev = process.argv.includes("--dev");
const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
const APP_ID = "com.github.kleinpimmel.jutsu";
const SERVICE_ID = `${APP_ID}.service`;

export async function buildAll({ outDir = join(root, "dist"), devMode = dev } = {}) {
  const appDir = join(outDir, "app");
  const serviceDir = join(outDir, "service");
  rmSync(appDir, { recursive: true, force: true });
  rmSync(serviceDir, { recursive: true, force: true });
  mkdirSync(appDir, { recursive: true });
  mkdirSync(serviceDir, { recursive: true });

  const define = {
    __APP_VERSION__: JSON.stringify(pkg.version),
    __DEV__: JSON.stringify(devMode),
    "process.env.NODE_ENV": JSON.stringify(devMode ? "development" : "production"),
  };

  // --- web app ---------------------------------------------------------------------------------------------------
  await build({
    entryPoints: [join(root, "app/src/main.tsx")],
    outfile: join(appDir, "main.js"),
    bundle: true,
    format: "iife",
    target: ["chrome53"],
    jsx: "automatic",
    jsxImportSource: "preact",
    minify: !devMode,
    sourcemap: devMode ? "inline" : false,
    legalComments: "none",
    define,
    loader: { ".svg": "text", ".png": "file", ".woff2": "file" },
    logLevel: "warning",
  });
  if (existsSync(join(root, "app/public"))) cpSync(join(root, "app/public"), appDir, { recursive: true });
  const html = readFileSync(join(root, "app/index.html"), "utf8").replace(/__APP_VERSION__/g, pkg.version);
  writeFileSync(join(appDir, "index.html"), html);
  await renderIcons(appDir);
  const appinfo = {
    id: APP_ID,
    version: pkg.version,
    vendor: "kleinpimmel",
    type: "web",
    main: "index.html",
    title: "Jutsu",
    appDescription: "Unofficial jut.su client",
    icon: "icon.png",
    largeIcon: "largeIcon.png",
    splashBackground: "splash.png",
    bgColor: "#000000",
    iconColor: "#0B0B10",
    resolution: "1920x1080",
    disableBackHistoryAPI: true,
    handlesRelaunch: true,
    supportTouchMode: false,
    requiredPermissions: ["time.query", "activity.operation"],
  };
  writeFileSync(join(appDir, "appinfo.json"), JSON.stringify(appinfo, null, 2) + "\n");

  // --- JS service ------------------------------------------------------------------------------------------------
  await bundleService({ outFile: join(serviceDir, "index.js"), define });
  writeFileSync(
    join(serviceDir, "services.json"),
    JSON.stringify(
      {
        id: SERVICE_ID,
        description: "jut.su site engine for the Jutsu app",
        services: [{ name: SERVICE_ID }],
      },
      null,
      2,
    ) + "\n",
  );
  writeFileSync(
    join(serviceDir, "package.json"),
    JSON.stringify({ name: SERVICE_ID, version: pkg.version, main: "index.js", private: true }, null, 2) +
      "\n",
  );
  return { appDir, serviceDir, version: pkg.version, appId: APP_ID };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const r = await buildAll();
  console.log(`built ${r.appId} ${r.version} → ${r.appDir}, ${r.serviceDir}`);
}
