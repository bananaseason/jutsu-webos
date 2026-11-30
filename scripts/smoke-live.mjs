// Live smoke (not in CI): runs the service handlers against the real jut.su, anonymously. Never logs in.
// Usage: node scripts/smoke-live.mjs
import { build } from "esbuild";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(root, "dist-dev/smoke-handlers.cjs");
await build({
  entryPoints: [join(root, "service/src/handlers.ts")],
  outfile: out,
  bundle: true,
  platform: "node",
  format: "cjs",
  target: ["node20"],
  define: { __APP_VERSION__: '"smoke"' },
  logLevel: "warning",
});
const { dispatch } = createRequire(import.meta.url)(out);
const UA =
  "Mozilla/5.0 (Web0S; Linux/SmartTV) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/53.0.2785.34 Safari/537.36 WebAppManager";

let failed = 0;
async function step(name, method, params, check) {
  const t0 = Date.now();
  const r = await dispatch(method, params);
  let verdict;
  try {
    verdict = check(r);
  } catch (e) {
    verdict = "CHECK THREW " + e.message;
  }
  const ok = verdict === true;
  if (!ok) failed++;
  console.log(
    `${ok ? "PASS" : "FAIL"}  ${name} (${Date.now() - t0} ms)${ok ? "" : "  -> " + verdict + " " + JSON.stringify(r).slice(0, 300)}`,
  );
  return r;
}

await step("about", "about", {}, (r) => r.ok && typeof r.data.node === "string");
const f = await step(
  "filters",
  "filters",
  { ua: UA },
  (r) => (r.ok && r.data.genres.length > 5) || "no genres",
);
if (f.ok)
  console.log(
    "      genres:",
    f.data.genres.length,
    "years:",
    f.data.years.length,
    "orders:",
    f.data.orders.length,
  );
// the site itself finds nothing for «наруто» (checked with curl, 2026-11-30): an ok reply with no items is right
await step(
  "search «наруто» (site has no match: ok, empty)",
  "search",
  { query: "наруто" },
  (r) => r.ok || "failed",
);
const s = await step(
  "search «ван пис» (UTF-8 ajax body)",
  "search",
  { query: "ван пис" },
  (r) => (r.ok && r.data.items.length > 0) || "no items",
);
if (s.ok)
  console.log(
    "      items:",
    s.data.items
      .slice(0, 3)
      .map((i) => `${i.slug}=${i.title}`)
      .join(" | "),
  );
await step("catalog default page 1", "catalog", {}, (r) => (r.ok && r.data.items.length > 0) || "no items");
const a = await step(
  "anime oneepiece",
  "anime",
  { slug: "oneepiece" },
  (r) => (r.ok && r.data.seasons.length > 0) || "no seasons",
);
if (a.ok) {
  const eps = a.data.seasons.reduce((n, g) => n + g.episodes.length, 0);
  console.log(
    `      ${a.data.title}: ${a.data.seasons.length} season groups, ${eps} episodes, first ${a.data.seasons[0].episodes[0].path}`,
  );
}
await step(
  "anime hub naruuto",
  "anime",
  { slug: "naruuto" },
  (r) => (r.ok && r.data.seasons.length > 0) || "no seasons",
);
await step(
  "episode anonymous → login_required",
  "episode",
  { path: "oneepiece/episode-1.html", ua: UA },
  (r) => (!r.ok && r.code === "login_required") || "expected login_required",
);
await step(
  "episode without ua → bad_request",
  "episode",
  { path: "oneepiece/episode-1.html" },
  (r) => (!r.ok && r.code === "bad_request") || "expected bad_request",
);
await step(
  "home anonymous",
  "home",
  {},
  (r) => (r.ok && r.data.loggedIn === false) || "expected anonymous home",
);
console.log(failed ? `${failed} step(s) FAILED` : "all steps passed");
process.exit(failed ? 1 : 0);
