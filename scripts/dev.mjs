// `npm run dev`: builds the app in watch mode into dist-dev/app and serves it at http://localhost:5173 together with
// POST /api/<method> (the TV service's handlers, bundled for desktop Node) and the /v/ stream proxy.
import { build, context } from "esbuild";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(root, "dist-dev");
const appDir = join(out, "app");
const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
const port = Number(process.env.PORT || 5173);

const define = {
  __APP_VERSION__: JSON.stringify(pkg.version),
  __DEV__: "true",
  "process.env.NODE_ENV": JSON.stringify("development"),
};

mkdirSync(appDir, { recursive: true });

// --- service (desktop Node) ------------------------------------------------------------------------------------------
const serviceFile = join(out, "service-dev.cjs");
await build({
  entryPoints: [join(root, "service/src/devserver.ts")],
  outfile: serviceFile,
  bundle: true,
  platform: "node",
  format: "cjs",
  target: ["node20"],
  sourcemap: "inline",
  define,
  logLevel: "warning",
});

// --- app (watch) -----------------------------------------------------------------------------------------------------
const entry = join(root, "app/src/main.tsx");
let ctx = null;
if (!existsSync(entry)) {
  console.warn(
    "dev: app/src/main.tsx does not exist yet (the app is written by another work package).\n" +
      "     The API bridge and static server still start; put the app in app/src and restart `npm run dev`.",
  );
} else {
  ctx = await context({
    entryPoints: [entry],
    outfile: join(appDir, "main.js"),
    bundle: true,
    format: "iife",
    target: ["chrome53"],
    jsx: "automatic",
    jsxImportSource: "preact",
    sourcemap: "inline",
    legalComments: "none",
    define,
    loader: { ".svg": "text", ".png": "file", ".woff2": "file" },
    logLevel: "info",
  });
  await ctx.watch();
}

function copyStatic() {
  if (existsSync(join(root, "app/public"))) cpSync(join(root, "app/public"), appDir, { recursive: true });
  const indexSrc = join(root, "app/index.html");
  if (existsSync(indexSrc)) {
    writeFileSync(
      join(appDir, "index.html"),
      readFileSync(indexSrc, "utf8").replace(/__APP_VERSION__/g, pkg.version),
    );
  } else {
    writeFileSync(
      join(appDir, "index.html"),
      "<!doctype html><meta charset=utf-8><title>jutsu dev</title><p>app/index.html is missing. API: POST /api/&lt;method&gt;</p>",
    );
  }
}
rmSync(join(appDir, "index.html"), { force: true });
copyStatic();
try {
  const { renderIcons } = await import("./icons.mjs");
  await renderIcons(appDir);
} catch (e) {
  console.warn("dev: icons skipped: " + e.message);
}

const { startDevServer } = createRequire(import.meta.url)(serviceFile);
const server = await startDevServer({ root: appDir, port });
console.log(`dev: http://localhost:${port}  (POST /api/<method>, GET /v/<token>)`);

for (const sig of ["SIGINT", "SIGTERM"]) {
  process.on(sig, async () => {
    server.close();
    if (ctx) await ctx.dispose();
    process.exit(0);
  });
}
