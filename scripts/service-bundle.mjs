// Bundles the JS service for Node 0.12 (webOS 4.x): esbuild (TS → one ES2015 file) → Babel preset-env node 0.12 with
// core-js polyfills (usage) → esbuild again (inlines the core-js requires) → Babel again (syntax only) → plain ES5.
import { build } from "esbuild";
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const NODE_TARGET = "0.12";

export async function bundleService({ outFile, define, entry = join(root, "service/src/index.ts") }) {
  const babel = await import("@babel/core");
  const work = join(root, "node_modules/.cache/jutsu-service");
  rmSync(work, { recursive: true, force: true });
  mkdirSync(work, { recursive: true });
  const common = {
    bundle: true,
    platform: "node",
    format: "cjs",
    target: ["es2015"],
    external: ["webos-service"],
    minify: false,
    sourcemap: false,
    define,
    logLevel: "warning",
  };

  // 1. TypeScript → one ES2015 CommonJS file (async/await, spread, ?. lowered)
  const step1 = join(work, "step1.js");
  await build({ ...common, entryPoints: [entry], outfile: step1 });

  // 2. polyfills for Node 0.12 (Promise, Map, Symbol, Object.assign, Array#includes, ...) and generators → regenerator
  const polyfilled = babel.transformSync(readFileSync(step1, "utf8"), {
    filename: step1,
    configFile: false,
    babelrc: false,
    sourceType: "script",
    compact: false,
    comments: false,
    targets: { node: NODE_TARGET }, // the polyfill plugins read the top-level targets
    presets: [["@babel/preset-env", { modules: false }]],
    plugins: [
      ["polyfill-corejs3", { method: "usage-global", version: "3.51" }],
      ["polyfill-regenerator", { method: "usage-global" }],
    ],
  });
  const step2 = join(work, "step2.js");
  writeFileSync(step2, polyfilled.code);

  // 3. inline the core-js / regenerator requires Babel added
  const step3 = join(work, "step3.js");
  await build({ ...common, entryPoints: [step2], outfile: step3 });

  // 4. esbuild's own runtime helpers still carry ES2015 syntax: lower the whole file to ES5 (no polyfills this time)
  const es5 = babel.transformSync(readFileSync(step3, "utf8"), {
    filename: step3,
    configFile: false,
    babelrc: false,
    sourceType: "script",
    compact: false,
    comments: false,
    presets: [["@babel/preset-env", { targets: { node: NODE_TARGET }, modules: false }]],
  });
  mkdirSync(dirname(outFile), { recursive: true });
  writeFileSync(outFile, es5.code + "\n");
  await assertEs5(outFile);

  // Mozilla's CA bundle: the TV's Node has a frozen root store (see net/http.ts)
  const caDir = join(dirname(outFile), "ca");
  mkdirSync(caDir, { recursive: true });
  copyFileSync(join(root, "service/ca/cacert.pem"), join(caDir, "cacert.pem"));
  return outFile;
}

/** parse the output as ES5: fails the build when a newer construct slipped through */
export async function assertEs5(file) {
  const acorn = await import("acorn");
  acorn.parse(readFileSync(file, "utf8"), { ecmaVersion: 5, sourceType: "script" });
}
