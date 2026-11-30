// Every regex of service/src/site/regex.ts must match its fixture: the alarm when jut.su changes its markup.
import { describe, expect, test } from "vitest";
import * as re from "../../../service/src/site/regex";
import { parseIsoDuration } from "../../../service/src/site/regex";
import { decodePviewBlob } from "../../../service/src/site/parse-episode";
import { fixture } from "./helpers";

const EP_ANON = "episode_oneepiece_1_anonymous.html";
const EP_HUB = "episode_naruuto_3_120_anonymous.html";
const EP_LI = "episode_oneepiece_1_logged_in.html";
const ANIME = "anime_oneepiece.html";
const AOT = "anime_shingekii.html";
const HUB = "naruuto_hub.html";
const HUB_S3 = "naruuto_season-3.html";
const HUB_FILM = "naruuto_film.html";
const CATALOG = "catalog_page1.html";
const BROWSE = "catalog_browse.html";
const SEARCH = "search_van_pis.html";
const HOME = "home_logged_in.html";

const ZEROS = "0".repeat(32);
const ONES = "1".repeat(32);

// RE name → [fixture | "<blob>" | "<literal:…>", expected first defined group (or null = "just matches")]
const CONTRACT: { [name: string]: [string, string | null] } = {
  RE_LOGIN_HASH: [EP_LI, ZEROS],
  RE_PLAYER_HASH: [EP_LI, ONES],
  RE_PVIEW_ID: [EP_LI, "685"],
  RE_PVIEW_BLOB: [EP_ANON, null],
  RE_PVIEW_CATEGORY: ["<blob>", "3"],
  RE_PVIEW_SEASON: ["<blob>", "0"],
  RE_PVIEW_EPISODE: ["<blob>", "1"],
  RE_PVIEW_ANIME: ["<blob>", "onepiece"],
  RE_VIDEO_DURATION: ["<blob>", "1500"],
  RE_VIDEO_INTRO_START: ["<blob>", "0"],
  RE_VIDEO_INTRO_END: ["<blob>", "125"],
  RE_VIDEO_OUTRO_START: ["<blob>", "1387"],
  RE_EPISODE_LOGGED_START: ['<literal:pview_id = "685"; episode_logged_start = 845;>', "845"],
  RE_SOURCE_TAG: [EP_LI, null],
  RE_ATTR: [EP_LI, null],
  RE_WAP_PLAYER: [EP_LI, "1080"],
  RE_EPISODE_H1: [EP_ANON, "Ван Пис 1 серия"],
  RE_EPISODE_TITLE: [EP_ANON, "Я - Луффи! Я стану Королём Пиратов!"],
  RE_META_DURATION: [EP_ANON, "T25M"],
  RE_ISO_DURATION: ["<literal:T25M>", null],
  RE_NEXT_EPISODE: [EP_ANON, "oneepiece/episode-2.html"],
  RE_EPISODE_POSTER: [EP_ANON, "https://gen.jut.su/uploads/preview/3/0/0/1_1536907292.jpg"],
  RE_EPISODE_ANIME_LINK: [EP_ANON, "oneepiece"],
  RE_EPISODE_ANIME_NAME: [EP_ANON, "Ван Пис"],
  RE_CANONICAL: [
    '<literal:<link rel="canonical" href="https://jut.su/oneepiece/episode-1.html"/>>',
    "https://jut.su/oneepiece/episode-1.html",
  ],
  RE_PAGE_TITLE: [EP_ANON, "Смотреть Ван Пис 1 серия на Jut.su"],
  RE_ANIME_NAME: [ANIME, "Ван Пис"],
  RE_ANIME_ALT_NAME: [ANIME, "One Piece"],
  RE_ANIME_ORIGINAL: [ANIME, "One Piece"],
  RE_ANIME_POSTER: [ANIME, "https://gen.jut.su/uploads/animethumbs/anime_onepiece.jpg"],
  RE_ANIME_H1: [AOT, "Атака титанов"],
  RE_ANIME_ONGOING: [ANIME, null],
  RE_ANIME_NOT_FOUND: ['<literal:<div class="clear berrors">>', null],
  RE_ANIME_FACTS: [ANIME, null],
  RE_ANIME_GENRES_LINE: [ANIME, null],
  RE_ANIME_THEMES_LINE: [AOT, null],
  RE_ANIME_YEARS_LINE: [AOT, null],
  RE_ANIME_FACT_LINK: [ANIME, "adventure"],
  RE_ANIME_AGE: [ANIME, "16"],
  RE_ANIME_DESCRIPTION: [ANIME, null],
  RE_DESCRIPTION_NOISE: [ANIME, null],
  RE_ANIME_SITE_RATING: [ANIME, "8.7"],
  RE_ANIME_SITE_VOTES: [AOT, "144922"],
  RE_LIST_TOKEN: [AOT, "shingekii-no-kyojin/season-1"],
  RE_HUB_H1: [HUB, "Наруто"],
  RE_HUB_SECTION: [HUB, "naruuto/season-1"],
  RE_SECTION_H1: [HUB_S3, "Боруто. Третий сезон Наруто"],
  RE_SECTION_FILM: [HUB_FILM, "naruuto/film-1.html"],
  RE_SEASON_HEADING_NUMBER: ["<literal:2 сезон>", "2"],
  RE_EPISODE_PATH: ["<literal:shingekii-no-kyojin/season-2/episode-3.html>", "shingekii-no-kyojin"],
  RE_SEASON_PATH: ["<literal:shingekii-no-kyojin/season-2/>", "shingekii-no-kyojin"],
  RE_CATALOG_ITEM: [CATALOG, null],
  RE_ITEM_NAME: [CATALOG, "Атака титанов"],
  RE_ITEM_LINES: [CATALOG, null],
  RE_ITEM_IMAGE: [CATALOG, "https://gen.jut.su/uploads/animethumbs/anime_shingeki-no-kyojin.jpg"],
  RE_ITEM_ONGOING: [SEARCH, null],
  RE_CATALOG_NEXT_PAGE: [CATALOG, "2"],
  RE_ITEM_YEAR: [BROWSE, "2025"],
  RE_FILTER_OPTION: [CATALOG, "anime_choose_ganre"],
  RE_HOME_QUEUE_BLOCK: [HOME, null],
  RE_HOME_QUEUE_HREF: [HOME, "shingekii-no-kyojin/season-3/episode-9.html"],
  RE_HOME_QUEUE_IMAGE: [HOME, "https://gen.jut.su/uploads/animethumbs/anime_shingeki-no-kyojin.jpg"],
  RE_HOME_QUEUE_TITLE: [HOME, "Атака титанов"],
  RE_HOME_QUEUE_EPISODE: [HOME, "9 серия (3 сезон)"],
  RE_HOME_QUEUE_PROGRESS: [HOME, "0"],
  RE_HOME_QUEUE_IDS: [HOME, "9001"],
  RE_HOME_REC_ITEM: [HOME, "fullmeetal-alchemist"],
  RE_HOME_NEW_ITEM: [HOME, "Боруто: Новое поколение"],
  RE_CLOUDFLARE: ["<literal:<html><head><title>Just a moment...</title></head><body>x</body></html>>", null],
  RE_LOGIN_FORM: [EP_ANON, "login_name"],
};

function subject(name: string): string {
  if (name === "<blob>") return decodePviewBlob(fixture(EP_LI));
  if (name.indexOf("<literal:") === 0) return name.slice("<literal:".length, -1);
  return fixture(name);
}

describe("regex contract", () => {
  test("every RE_* is in the contract (and no dead entries)", () => {
    const names = Object.keys(re)
      .filter((n) => n.indexOf("RE_") === 0 && (re as Record<string, unknown>)[n] instanceof RegExp)
      .sort();
    expect(names).toEqual(Object.keys(CONTRACT).sort());
  });

  test("no pattern carries the g or y flag (shared state)", () => {
    for (const name of Object.keys(CONTRACT)) {
      const r = (re as Record<string, unknown>)[name] as RegExp;
      expect(r.flags, name).toBe("");
    }
  });

  for (const name of Object.keys(CONTRACT)) {
    test(name + " matches its fixture", () => {
      const [fx, expected] = CONTRACT[name];
      const pattern = (re as Record<string, unknown>)[name] as RegExp;
      const m = pattern.exec(subject(fx));
      expect(m, name + " no longer matches " + fx).not.toBeNull();
      if (expected !== null && m) {
        const groups = m.slice(1).filter((g) => g !== undefined);
        expect(groups.length ? groups[0] : m[0]).toBe(expected);
      }
    });
  }
});

describe("page markers", () => {
  test("episode page", () => {
    const anon = fixture(EP_ANON);
    expect(anon).toContain(re.GATED_MARK);
    expect(anon).toContain(re.PLACEHOLDER_SOURCE_MARK);
    expect(fixture(EP_LI)).not.toContain(re.GATED_MARK);
    expect(re.isPlaceholderSource("https://gen.jut.su/templates/school/images/pixel.png?720")).toBe(true);
    expect(re.isPlaceholderSource("https://example.invalid/720.mp4")).toBe(false);
  });

  test("anime page", () => {
    const page = fixture(ANIME);
    expect(page).toContain(re.EPISODE_LIST_START);
    expect(page).toContain(re.EPISODE_LIST_END);
  });

  test("the hub episode page: h1 variant, absolute next link, letter-prefixed ids", () => {
    const page = fixture(EP_HUB);
    expect(re.RE_EPISODE_H1.exec(page)![1]).toBe("Боруто: 120 серия");
    expect(re.RE_NEXT_EPISODE.exec(page)![1]).toBe("naruuto/season-3/episode-121.html");
    expect(re.RE_PVIEW_ID.exec(page)![1]).toBe("n942");
  });

  test("the list token tells a season link, a heading and a button apart", () => {
    const m = re.RE_LIST_TOKEN.exec(
      '<a href="https://jut.su/x/season-1/episode-26.html" class="short-btn green video the_hildi" title="t"><i>X </i>26 серия<sup title="Серия вне сюжета манги (филлер)"></sup></a>',
    )!;
    expect(m[6]).toBe("x/season-1/episode-26.html");
    expect(m[8]).toBe("26 серия");
    expect(m[9]).toContain("филлер");
  });
});

describe("small helpers", () => {
  test("parseIsoDuration", () => {
    const cases: Array<[string, number | null]> = [
      ["T25M", 1500],
      ["PT1H2M3S", 3723],
      ["T45S", 45],
      ["", null],
      ["garbage", null],
      ["PT", null],
    ];
    for (const [value, seconds] of cases) expect(parseIsoDuration(value), value).toBe(seconds);
  });

  test("url builders", () => {
    expect(re.animePath("oneepiece")).toBe("/oneepiece/");
    expect(re.seasonPath("aot", 2)).toBe("aot/season-2/");
    expect(re.episodePath("oneepiece", 1)).toBe("oneepiece/episode-1.html");
    expect(re.episodePath("aot", 3, 2)).toBe("aot/season-2/episode-3.html");
    expect(re.episodePath("oneepiece", 4, null, "film")).toBe("oneepiece/film-4.html");
    expect(re.catalogPath()).toBe("/anime/");
    expect(re.catalogPath(3)).toBe("/anime/page-3/");
    expect(re.posterUrl("x")).toBe("https://gen.jut.su/uploads/animethumbs/anime_x.jpg");
    expect(re.absoluteUrl("/uploads/a.jpg")).toBe("https://jut.su/uploads/a.jpg");
    expect(re.absoluteUrl("//gen.jut.su/a.jpg")).toBe("https://gen.jut.su/a.jpg");
    expect(re.absoluteUrl("https://gen.jut.su/a.jpg")).toBe("https://gen.jut.su/a.jpg");
  });
});
