import { describe, expect, test } from "vitest";
import { parseHome } from "../../../service/src/site";
import { fixture } from "./helpers";

describe("parseHome (logged in)", () => {
  const home = parseHome(fixture("home_logged_in.html"));

  test("logged in", () => {
    expect(home.loggedIn).toBe(true);
  });

  test("«На очереди» in the site's order, with ids, progress and season", () => {
    expect(home.queue).toEqual([
      {
        slug: "shingekii-no-kyojin",
        title: "Атака титанов",
        episodePath: "shingekii-no-kyojin/season-3/episode-9.html",
        episodeLabel: "9 серия (3 сезон)",
        poster: "https://gen.jut.su/uploads/animethumbs/anime_shingeki-no-kyojin.jpg", // the thumbnail's name is not the slug
        progressPct: 0,
        season: 3,
        number: 9,
        pviewId: "9001",
        category: "11",
      },
      {
        slug: "oneepiece",
        title: "Ван Пис",
        episodePath: "oneepiece/episode-1.html",
        episodeLabel: "1 серия",
        poster: "https://gen.jut.su/uploads/animethumbs/anime_onepiece.jpg",
        progressPct: 0,
        number: 1,
        pviewId: "685",
        category: "3",
      },
      {
        slug: "fullmeetal-alchemist",
        title: "Стальной алхимик",
        episodePath: "fullmeetal-alchemist/season-2/episode-6.html",
        episodeLabel: "6 серия (2 сезон)",
        poster: "https://gen.jut.su/uploads/animethumbs/anime_fullmetal-alchemist.jpg",
        progressPct: 62,
        season: 2,
        number: 6,
        pviewId: "9003",
        category: "7",
      },
      {
        slug: "neon-evangelion",
        title: "Евангелион",
        episodePath: "neon-evangelion/film-2.html",
        episodeLabel: "2 фильм",
        poster: "https://gen.jut.su/uploads/animethumbs/anime_neon-evangelion.jpg",
        progressPct: 0,
        number: 2,
        pviewId: "9004",
        category: "29",
      },
    ]);
  });

  test("a film has no season", () => {
    expect(home.queue[3].season).toBeUndefined();
  });

  test("«Рекомендации»: teaser as info, entities unescaped", () => {
    expect(home.recommendations.map((r) => r.slug)).toEqual([
      "fullmeetal-alchemist",
      "neon-evangelion",
      "shingekii-no-kyojin",
    ]);
    expect(home.recommendations[0].info).toBe("Алхимия и поиск философского камня");
    expect(home.recommendations[2].info).toBe("Человечество за стенами против титанов & не только");
    expect(home.recommendations[1].poster).toBe(
      "https://gen.jut.su/uploads/animethumbs/anime_neon-evangelion.jpg",
    );
  });

  test("«Новые серии»: episode blocks only (a manga chapter is skipped), ml_padding labels too", () => {
    expect(home.newEpisodes).toEqual([
      {
        slug: "naruuto",
        title: "Боруто: Новое поколение",
        label: "293 серия: Разлука",
        episodePath: "naruuto/season-3/episode-293.html",
        preview: "https://gen.jut.su/uploads/previews/9991/3/293.jpg",
      },
      {
        slug: "kyoufu-collector",
        title: "Коллекционер ужасов",
        label: "8 серия",
        episodePath: "kyoufu-collector/episode-8.html",
        preview: "https://gen.jut.su/uploads/previews/1389/0/8.jpg",
      },
      {
        slug: "koori-no-jouheki",
        title: "Ледяная стена",
        label: "9 серия (2 сезон)",
        episodePath: "koori-no-jouheki/season-2/episode-9.html",
        preview: "https://gen.jut.su/uploads/previews/1301/2/9.jpg",
      },
      {
        slug: "shuiro-no-kamen",
        title: "Маска вермильона",
        label: "8 серия",
        episodePath: "shuiro-no-kamen/episode-8.html",
        preview: "https://gen.jut.su/uploads/previews/1387/0/8.jpg",
      },
    ]);
    expect(home.newEpisodes.some((n) => n.episodePath.indexOf("boruto/") === 0)).toBe(false);
  });
});

describe("parseHome: edge cases", () => {
  test("duplicate queue entries and tiles are dropped, the first one wins", () => {
    const page = fixture("home_logged_in.html");
    const block = /<div class="anime_next_block">[\s\S]*?<\/a>\n<\/div>/.exec(page)![0];
    const doubled = page.replace(block, block + block);
    expect(parseHome(doubled).queue.length).toBe(4);
    const rec = /<div class="rec_all_anime_rec_item">[\s\S]*?<\/a><\/div>\n<\/div>/.exec(page)![0];
    expect(parseHome(page.replace(rec, rec + rec)).recommendations.length).toBe(3);
  });

  test("progress is clamped to 0..100 and a missing line is 0", () => {
    const page = fixture("home_logged_in.html");
    expect(parseHome(page.replace("width: 62%", "width: 140%")).queue[2].progressPct).toBe(100);
    expect(
      parseHome(page.replace(/<span class="a_dur_line a_dur_line_next"[^>]*>/g, "<span>")).queue[2]
        .progressPct,
    ).toBe(0);
  });

  test("a season label without season-K in the path gives the season", () => {
    const page = fixture("home_logged_in.html")
      .replace("oneepiece/episode-1.html", "oneepiece/episode-1.html")
      .replace('title="1 серия">1 серия', 'title="4 серия (3 сезон)">4 серия (3 сезон)');
    expect(parseHome(page).queue[1].season).toBe(3);
  });

  test("an anonymous page has no queue and no recommendations; new episodes stay", () => {
    const page = fixture("home_logged_in.html").replace(
      "var dle_login_hash = '" + "0".repeat(32) + "'",
      "var dle_login_hash = ''",
    );
    const home = parseHome(page);
    expect(home.loggedIn).toBe(false);
    expect(home.queue).toEqual([]);
    expect(home.recommendations).toEqual([]);
    expect(home.newEpisodes.length).toBe(4);
  });

  test("garbage in, an empty home out (never throws)", () => {
    expect(parseHome("")).toEqual({ loggedIn: false, queue: [], newEpisodes: [], recommendations: [] });
  });

  test("a queue entry without a title or image falls back to the slug and the poster URL", () => {
    const html =
      "<script>var dle_login_hash = 'abc';</script>" +
      '<div class="anime_next_block"><a href="https://jut.su/foo/episode-3.html" class="anime_next_block_link"></a></div>';
    const q = parseHome(html).queue;
    expect(q).toEqual([
      {
        slug: "foo",
        title: "foo",
        episodePath: "foo/episode-3.html",
        episodeLabel: "",
        poster: "https://gen.jut.su/uploads/animethumbs/anime_foo.jpg",
        progressPct: 0,
        number: 3,
      },
    ]);
  });
});
