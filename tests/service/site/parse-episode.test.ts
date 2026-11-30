import { describe, expect, test } from "vitest";
import {
  GatedError,
  LoginRequiredError,
  SiteParseError,
  decodePviewBlob,
  isGated,
  parseEpisode,
  parseEpisodeMeta,
  parseSources,
  parseTimecodes,
} from "../../../service/src/site";
import { fixture } from "./helpers";

const OP1 = "oneepiece/episode-1.html";
const AOT = "shingekii-no-kyojin/season-2/episode-3.html";
const HUB = "naruuto/season-3/episode-120.html";

function pixel(html: string): string {
  return html.replace(
    /https:\/\/example\.invalid\/(\d+)\.mp4/g,
    "https://gen.jut.su/templates/school/images/pixel.png?$1",
  );
}

describe("parseEpisode: a logged-in page", () => {
  const page = fixture("episode_oneepiece_1_logged_in.html");

  test("everything the player needs", () => {
    expect(parseEpisode(page, OP1)).toEqual({
      path: OP1,
      slug: "oneepiece",
      animeTitle: "Ван Пис",
      title: "Я - Луффи! Я стану Королём Пиратов!",
      label: "Ван Пис 1 серия",
      number: 1,
      pviewId: "685",
      category: "3",
      durationS: 1500,
      introStartS: 0,
      introEndS: 125,
      outroStartS: 1387,
      nextPath: "oneepiece/episode-2.html",
      poster: "https://gen.jut.su/uploads/preview/3/0/0/1_1536907292.jpg",
      sources: [
        { quality: 1080, url: "https://example.invalid/1080.mp4" },
        { quality: 720, url: "https://example.invalid/720.mp4" },
        { quality: 480, url: "https://example.invalid/480.mp4" },
        { quality: 360, url: "https://example.invalid/360.mp4" },
      ],
    });
  });

  test("a season episode: season from the path, ids from the blob", () => {
    const ep = parseEpisode(fixture("episode_shingekii_s2e3_logged_in.html"), AOT);
    expect(ep.season).toBe(2);
    expect(ep.number).toBe(3);
    expect(ep.pviewId).toBe("6030");
    expect(ep.category).toBe("11");
    expect(ep.durationS).toBe(1452);
    expect([ep.introStartS, ep.introEndS, ep.outroStartS]).toEqual([177, 267, 1330]);
    expect(ep.nextPath).toBe("shingekii-no-kyojin/season-2/episode-4.html");
    expect(ep.label).toBe("Атака титанов 2 сезон 3 серия");
  });

  test("a leading slash in the path is dropped", () => {
    expect(parseEpisode(page, "/" + OP1).path).toBe(OP1);
  });

  test("the saved position (episode_logged_start) is the resume point", () => {
    expect(parseEpisode(page, OP1).resumeS).toBeUndefined();
    const withResume = page.replace('pview_id = "685";', 'pview_id = "685"; episode_logged_start = 845;');
    expect(parseEpisode(withResume, OP1).resumeS).toBe(845);
  });

  test("the duration falls back to the ISO meta tag when the blob has none", () => {
    expect(parseEpisodeMeta('<meta itemprop="duration" content="T23M54S"/>', OP1).durationS).toBe(1434);
    expect(parseEpisodeMeta("<p></p>", OP1).durationS).toBeUndefined();
  });

  test("no next link on the last episode", () => {
    const last = page.replace("there_is_link_to_next_episode", "x");
    expect(parseEpisode(last, OP1).nextPath).toBeUndefined();
  });

  test("the player's first base64 blob (settings) is skipped for the one with pview_ globals", () => {
    const script = decodePviewBlob(page);
    expect(script).toContain('pview_category = "3"');
    expect(script).toContain("this_video_duration = 1500");
    expect(decodePviewBlob('eval( Base64.decode( "aGVsbG8=" ) )')).toBe(""); // "hello": no pview globals
    expect(decodePviewBlob('eval( Base64.decode( "aGVsbG8" ) )')).toBe("");
    expect(decodePviewBlob("<html></html>")).toBe("");
  });
});

describe("parseEpisode: errors", () => {
  test("an anonymous page: LoginRequiredError", () => {
    expect(() => parseEpisode(fixture("episode_oneepiece_1_anonymous.html"), OP1)).toThrow(
      LoginRequiredError,
    );
    expect(() => parseEpisode(fixture("episode_naruuto_3_120_anonymous.html"), HUB)).toThrow(
      LoginRequiredError,
    );
    try {
      parseEpisode(fixture("episode_oneepiece_1_anonymous.html"), OP1);
    } catch (e) {
      expect((e as LoginRequiredError).code).toBe("login_required");
    }
  });

  test("a logged-in page with placeholder sources: GatedError", () => {
    const page = pixel(fixture("episode_oneepiece_1_logged_in.html"));
    expect(() => parseEpisode(page, OP1)).toThrow(GatedError);
    try {
      parseEpisode(page, OP1);
    } catch (e) {
      expect((e as GatedError).code).toBe("gated");
    }
  });

  test("the Jutsu+ gate on a logged-in page: GatedError even with sources", () => {
    const page = fixture("episode_oneepiece_1_logged_in.html").replace(
      '<div class="post_media pm_videojs plus_player">',
      '<div class="post_media pm_videojs plus_player"><div class="tab_need_plus"></div>',
    );
    expect(() => parseEpisode(page, OP1)).toThrow(GatedError);
  });

  test("no <source> at all: SiteParseError", () => {
    const page = fixture("episode_oneepiece_1_logged_in.html")
      .replace(/<source[^>]*>/g, "")
      .replace(/data-player-\d+="[^"]*"/g, "");
    expect(() => parseEpisode(page, OP1)).toThrow(SiteParseError);
    try {
      parseEpisode(page, OP1);
    } catch (e) {
      expect((e as SiteParseError).code).toBe("parse");
    }
  });

  test("parseEpisodeMeta never throws about the sources", () => {
    const meta = parseEpisodeMeta(fixture("episode_oneepiece_1_anonymous.html"), OP1);
    expect(meta.sources).toEqual([]);
    expect(meta.pviewId).toBe("685");
    expect(meta.category).toBe("3");
    expect([meta.introStartS, meta.introEndS, meta.outroStartS]).toEqual([0, 125, 1387]);
    expect(parseEpisodeMeta(pixel(fixture("episode_oneepiece_1_logged_in.html")), OP1).sources).toEqual([]);
  });

  test("neither an id nor a recognisable path: SiteParseError", () => {
    expect(() => parseEpisodeMeta("<html></html>", "foo/bar")).toThrow(SiteParseError);
    // a recognisable path is enough
    expect(parseEpisodeMeta("<html></html>", OP1).number).toBe(1);
  });
});

describe("the /naruuto/ hub episode", () => {
  const meta = parseEpisodeMeta(fixture("episode_naruuto_3_120_anonymous.html"), HUB);

  test("letter-prefixed ids, season and number from the path", () => {
    expect(meta.slug).toBe("naruuto");
    expect(meta.season).toBe(3);
    expect(meta.number).toBe(120);
    expect(meta.pviewId).toBe("n942");
    expect(meta.category).toBe("n");
    expect(meta.label).toBe("Боруто: 120 серия");
  });

  test("duration, absolute next link, timecodes", () => {
    expect(meta.durationS).toBe(1434);
    expect(meta.nextPath).toBe("naruuto/season-3/episode-121.html");
    expect([meta.introStartS, meta.introEndS, meta.outroStartS]).toEqual([0, 94, 1314]);
  });

  test("a path the regexp does not know falls back to the page's own globals", () => {
    const m = parseEpisodeMeta(fixture("episode_naruuto_3_120_anonymous.html"), "odd/path.html");
    expect(m.slug).toBe("naruto"); // pview_anime is the site's own id, not the URL slug
    expect(m.number).toBe(120);
    expect(m.season).toBe(3);
  });
});

describe("isGated", () => {
  test("gate mark or placeholder sources", () => {
    expect(isGated(fixture("episode_oneepiece_1_anonymous.html"))).toBe(true);
    expect(isGated(pixel(fixture("episode_oneepiece_1_logged_in.html")))).toBe(true);
    expect(isGated(fixture("episode_oneepiece_1_logged_in.html"))).toBe(false);
    expect(isGated("<html></html>")).toBe(false);
  });
});

describe("parseSources", () => {
  test("highest quality first, first tag of a quality wins, entities unescaped", () => {
    const html =
      '<source src="http://a/360.mp4?x=1&amp;y=2" res="360"/><source src="http://a/1080.mp4" label="1080p" res="1080"/>' +
      '<source src="http://a/dup.mp4" res="360"/><source src="http://a/720.mp4" label="720p"/><source src="x" res="hd"/>';
    expect(parseSources(html)).toEqual([
      { quality: 1080, url: "http://a/1080.mp4" },
      { quality: 720, url: "http://a/720.mp4" },
      { quality: 360, url: "http://a/360.mp4?x=1&y=2" },
    ]);
  });

  test("falls back to data-player-* when there are no usable <source> tags", () => {
    expect(
      parseSources('<span data-player-720="http://a/720.mp4" data-player-1080="http://a/1080.mp4">'),
    ).toEqual([
      { quality: 1080, url: "http://a/1080.mp4" },
      { quality: 720, url: "http://a/720.mp4" },
    ]);
    expect(parseSources("<p>nothing</p>")).toEqual([]);
  });
});

describe("parseTimecodes sanity", () => {
  const tc = (s: string, d: number | null) => {
    const r = parseTimecodes(s, d);
    return [r.introStartS, r.introEndS, r.outroStartS];
  };
  const script = "video_intro_start = 0; video_intro_end = 125; video_outro_start = 1387;";

  test("a sane page", () => {
    expect(tc(script, 1500)).toEqual([0, 125, 1387]);
    expect(tc("video_intro_start = 44; video_intro_end = 125; video_outro_start = 1395;", 1430)).toEqual([
      44, 125, 1395,
    ]);
  });
  test("quoted values and no duration", () => {
    expect(tc('video_intro_start = "10"; video_intro_end = "90"; video_outro_start = "1200";', null)).toEqual(
      [10, 90, 1200],
    );
  });
  test("the opening needs both ends, in order, inside the video", () => {
    expect(tc("video_intro_start = 0;", 1500)).toEqual([null, null, null]);
    expect(tc("video_intro_end = 90;", 1500)).toEqual([null, null, null]);
    expect(tc("video_intro_start = 90; video_intro_end = 90;", 1500)).toEqual([null, null, null]);
    expect(tc("video_intro_start = 100; video_intro_end = 50;", 1500)).toEqual([null, null, null]);
    expect(tc("video_intro_start = 0; video_intro_end = 1500;", 1500)).toEqual([null, null, null]);
  });
  test("the ending starts after the opening and before the end", () => {
    expect(tc("video_intro_start = 0; video_intro_end = 125; video_outro_start = 125;", 1500)).toEqual([
      0,
      125,
      null,
    ]);
    expect(tc("video_intro_start = 0; video_intro_end = 125; video_outro_start = 60;", 1500)).toEqual([
      0,
      125,
      null,
    ]);
    expect(tc("video_intro_start = 0; video_intro_end = 125; video_outro_start = 1500;", 1500)).toEqual([
      0,
      125,
      null,
    ]);
  });
  test("an ending without an opening is kept when it makes sense", () => {
    expect(tc("video_outro_start = 1387;", 1500)).toEqual([null, null, 1387]);
    expect(tc("video_outro_start = 0;", 1500)).toEqual([null, null, null]);
  });
  test("nothing on the page", () => {
    expect(tc("", 1500)).toEqual([null, null, null]);
  });
});
