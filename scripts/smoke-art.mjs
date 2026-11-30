// Live artwork check (not in CI): resolves art for known jut.su slugs through the real `artwork` handler against the
// real AniList / Kitsu, anonymously (no jut.su login; pages are read only for items without an original title).
// Usage: node scripts/smoke-art.mjs [--no-original]   (--no-original: ask with the Russian title only, like list cards)
import { build } from "esbuild";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(root, "dist-dev/smoke-art.cjs");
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

// slug, Russian title as the site shows it, original title as the anime page shows it, first year
const SAMPLE = [
  ["horimiya", "Хоримия", "Horimiya", 2021],
  ["shingekii-no-kyojin", "Атака титанов", "Shingeki no Kyojin", 2013],
  ["oneepiece", "Ван-Пис", "One Piece", 1999],
  ["naruuto", "Наруто", "Naruto", 2002],
  ["kusuriya-no-hitorigoto", "Монолог фармацевта", "Kusuriya no Hitorigoto", 2023],
  ["bleach", "Блич", "Bleach", 2004],
  ["jujutsu-kaisen", "Магическая битва", "Jujutsu Kaisen", 2020],
  ["kimetsu-no-yaiba", "Клинок, рассекающий демонов", "Kimetsu no Yaiba", 2019],
  ["chainsaw-man", "Человек-бензопила", "Chainsaw Man", 2022],
  ["spy-x-family", "Семья шпиона", "Spy x Family", 2022],
  ["mob-psycho-100", "Моб Психо 100", "Mob Psycho 100", 2016],
  [
    "kaguya-sama",
    "Госпожа Кагуя: В любви как на войне",
    "Kaguya-sama wa Kokurasetai: Tensai-tachi no Renai Zunousen",
    2019,
  ],
  ["dr-stone", "Доктор Стоун", "Dr. Stone", 2019],
  ["vinland-saga", "Сага о Винланде", "Vinland Saga", 2019],
  ["frieren", "Провожающая в последний путь Фрирен", "Sousou no Frieren", 2023],
];
const noOriginal = process.argv.indexOf("--no-original") >= 0;
const items = SAMPLE.map(([slug, title, original, year]) => {
  const q = { slug, title };
  if (!noOriginal) {
    q.originalTitle = original;
    q.years = [year];
  }
  return q;
});

const t0 = Date.now();
const r = await dispatch("artwork", { items });
console.log("reply ok:", r.ok, "in", Date.now() - t0, "ms");
if (!r.ok) {
  console.log(r);
  process.exit(1);
}
let hits = 0;
let banners = 0;
SAMPLE.forEach(([slug]) => {
  const a = r.data.art[slug];
  if (a) hits++;
  if (a && a.banner) banners++;
  // the AniList media id is in the image file name (bx<id>-…): enough to eyeball a wrong match
  const id = a && a.cover ? (/\/(?:b|bx)(\d+)-/.exec(a.cover) || [])[1] : "";
  console.log(
    slug.padEnd(24),
    a === undefined
      ? "UNDECIDED"
      : a === null
        ? "null"
        : `${a.source} id=${id || "?"} banner=${a.banner ? "yes" : "no"} cover=${a.cover ? "yes" : "no"}`,
  );
});
console.log(`hit rate ${hits}/${SAMPLE.length}, banner ${banners}/${hits}`);
