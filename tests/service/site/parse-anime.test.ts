import { describe, expect, test } from "vitest";
import {
  NotFoundError,
  SiteParseError,
  hubSections,
  parseAnime,
  parseAnimeFacts,
  parseDescription,
  parseEpisodeList,
} from "../../../service/src/site";
import { fixture } from "./helpers";

function hubPages(): { [section: string]: string } {
  return {
    "naruuto/season-1": fixture("naruuto_season-1.html"),
    "naruuto/season-2": fixture("naruuto_season-2.html"),
    "naruuto/season-3": fixture("naruuto_season-3.html"),
    "naruuto/film": fixture("naruuto_film.html"),
  };
}

describe("an anime without seasons (arcs), logged in", () => {
  const a = parseAnime(fixture("anime_oneepiece_logged_in.html"), "oneepiece");

  test("titles, poster, facts", () => {
    expect(a.slug).toBe("oneepiece");
    expect(a.title).toBe("Ван Пис");
    expect(a.originalTitle).toBe("One Piece");
    expect(a.altTitle).toBe("One Piece");
    expect(a.poster).toBe("https://gen.jut.su/uploads/animethumbs/anime_onepiece.jpg");
    expect(a.genres).toEqual(["приключения", "боевик", "комедия", "драма", "фэнтези"]);
    expect(a.years).toBe("1999");
    expect(a.ageRating).toBe(16);
    expect(a.ongoing).toBe(true);
  });

  test("the description: hidden <i> words and the review link dropped, <br> = line break", () => {
    expect(a.description).toContain(
      "Бороздящие просторы Гранд-Лайна пираты уже отчаялись найти таинственное сокровище",
    );
    expect(a.description).not.toContain("Чоппер");
    expect(a.description).not.toContain("обзор");
    expect(a.description).not.toContain("<");
    expect(a.description!.split("\n").length).toBe(2);
  });

  test("arcs are groups without a season number; document order", () => {
    expect(a.seasons.map((s) => s.title)).toEqual([
      "На заре приключений",
      "Оранж-Таун",
      "Деревня Сиропа",
      "Ресторан Барати",
      "Арлонг-Парк",
      "Эльбаф",
      "Полнометражные фильмы",
    ]);
    expect(a.seasons.every((s) => s.season === undefined)).toBe(true);
    expect(a.seasons[0].episodes.map((e) => e.number)).toEqual([1, 2]);
  });

  test("watched marks and kinds", () => {
    const eps = a.seasons
      .slice(0, 6)
      .reduce<Array<{ watched: boolean; kind: string }>>((acc, s) => acc.concat(s.episodes), []);
    expect(eps.length).toBe(12);
    expect(eps.every((e) => e.watched && e.kind === "episode")).toBe(true);
    const films = a.seasons[6].episodes;
    expect(films.map((f) => [f.number, f.kind, f.watched, f.path])).toEqual([
      [13, "film", false, "oneepiece/film-13.html"],
      [14, "film", false, "oneepiece/film-14.html"],
    ]);
    expect(films[0].season).toBeUndefined();
    expect(a.seasons[0].episodes[0]).toEqual({
      path: "oneepiece/episode-1.html",
      number: 1,
      kind: "episode",
      label: "1 серия",
      watched: true,
    });
  });
});

describe("an anime with numbered seasons", () => {
  const anon = parseAnime(fixture("anime_shingekii.html"), "shingekii-no-kyojin");

  test("season link + heading give a numbered season; the films group has none", () => {
    expect(anon.seasons.map((s) => [s.title, s.season])).toEqual([
      ["1 сезон", 1],
      ["2 сезон", 2],
      ["3 сезон", 3],
      ["4 сезон", 4],
      ["Полнометражные фильмы", undefined],
    ]);
    expect(anon.seasons[3].episodes.map((e) => [e.season, e.number])).toEqual([
      [4, 1],
      [4, 2],
      [4, 29],
      [4, 30],
    ]);
    expect(anon.seasons[4].episodes.every((e) => e.kind === "film" && e.season === undefined)).toBe(true);
  });

  test("facts: genres, years, age, original title", () => {
    expect(anon.title).toBe("Атака титанов");
    expect(anon.genres).toEqual(["приключения", "боевик", "драма", "фэнтези", "триллер"]);
    expect(anon.years).toBe("2013, 2017, 2018, 2020");
    expect(anon.ageRating).toBe(18);
    expect(anon.originalTitle).toBe("Shingeki no Kyojin");
    expect(anon.ongoing).toBe(false);
  });

  test("anonymous pages carry no watched marks; the logged-in capture does (films too)", () => {
    expect(anon.seasons.every((s) => s.episodes.every((e) => !e.watched))).toBe(true);
    const li = parseAnime(fixture("anime_shingekii_logged_in.html"), "shingekii-no-kyojin");
    const all = li.seasons.reduce<boolean[]>((acc, s) => acc.concat(s.episodes.map((e) => e.watched)), []);
    expect(all.some((w) => w)).toBe(true);
    expect(li.title).toBe("Атака титанов");
  });

  test("a mixed page: only buttons with the class are watched", () => {
    const html = fixture("anime_shingekii.html").replace(
      'href="/shingekii-no-kyojin/season-1/episode-1.html" class="short-btn black video the_hildi"',
      'href="/shingekii-no-kyojin/season-1/episode-1.html" class="short-btn black video the_hildi this_anime_was_watched"',
    );
    const a = parseAnime(html, "shingekii-no-kyojin");
    expect(a.seasons[0].episodes.map((e) => e.watched)).toEqual([true, false]);
  });

  test("the site facts (extra) and the rating", () => {
    const f = parseAnimeFacts(fixture("anime_shingekii.html"));
    expect(f.themes.map((t) => t.key)).toEqual(["military", "shonen", "superpower"]);
    expect(f.genres[0]).toEqual({ key: "adventure", label: "приключения" });
    expect(f.years).toEqual([2013, 2017, 2018, 2020]);
    expect(f.siteRating).toBe(8.6);
    expect(f.siteVotes).toBe(144922);
  });
});

describe("a franchise hub", () => {
  test("hubSections lists season and film sections only; [] for a normal page", () => {
    expect(hubSections(fixture("naruuto_hub.html"))).toEqual([
      "naruuto/season-1",
      "naruuto/season-2",
      "naruuto/season-3",
      "naruuto/film",
    ]);
    expect(hubSections(fixture("anime_oneepiece.html"))).toEqual([]);
    expect(hubSections(fixture("naruuto_season-1.html"))).toEqual([]);
  });

  const a = parseAnime(fixture("naruuto_hub.html"), "naruuto", hubPages());

  test("merged into one anime: hub title, first tile, facts of the first season page", () => {
    expect(a.slug).toBe("naruuto");
    expect(a.title).toBe("Наруто");
    expect(a.poster).toBe("https://gen.jut.su/templates/school/images/anime_naruto_season-1.jpg");
    expect(a.originalTitle).toBe("Naruto");
    expect(a.ageRating).toBe(16);
    expect(a.ongoing).toBe(false);
    expect(a.description).toContain("Наруто Узумаки");
  });

  test("a numbered season per season page (arcs flattened), then the films", () => {
    expect(a.seasons.map((s) => [s.title, s.season])).toEqual([
      ["Первый сезон Наруто", 1],
      ["Второй сезон Наруто", 2],
      ["Боруто. Третий сезон Наруто", 3],
      ["Полнометражные фильмы Наруто", undefined],
    ]);
    expect(a.seasons[0].episodes[0].path).toBe("naruuto/season-1/episode-1.html");
    expect(a.seasons[2].episodes.map((e) => e.number)).toEqual([1, 2, 19, 20, 292, 293]);
    const films = a.seasons[3].episodes;
    expect(films.length).toBe(11);
    expect(films[0]).toEqual({
      path: "naruuto/film-1.html",
      number: 1,
      kind: "film",
      label: "Первый фильм Наруто: Большой боевик! Книга Искусств Ниндзя Снежной Принцессы!",
      watched: false,
    });
  });

  test("filler marks come from the <sup> after the button text", () => {
    const s1 = a.seasons[0].episodes;
    expect(s1.filter((e) => e.filler).map((e) => e.number)).toEqual([26, 97, 219]);
    expect(s1.filter((e) => !e.filler).every((e) => e.filler === undefined)).toBe(true);
    expect(a.seasons[1].episodes.filter((e) => e.filler).length).toBeGreaterThan(0);
    expect(a.seasons[2].episodes.some((e) => e.filler)).toBe(false);
  });

  test("a section page that was not passed: SiteParseError", () => {
    const pages = hubPages();
    delete pages["naruuto/season-2"];
    expect(() => parseAnime(fixture("naruuto_hub.html"), "naruuto", pages)).toThrow(SiteParseError);
    expect(() => parseAnime(fixture("naruuto_hub.html"), "naruuto")).toThrow(SiteParseError);
  });

  test("ongoing is true when any section page says so", () => {
    const pages = hubPages();
    pages["naruuto/season-3"] = pages["naruuto/season-3"].replace(
      "</div><!--end content -->",
      "<p>В данный момент выходят новые серии</p></div><!--end content -->",
    );
    expect(parseAnime(fixture("naruuto_hub.html"), "naruuto", pages).ongoing).toBe(true);
  });
});

describe("errors and edge cases", () => {
  test("the site's not-found page", () => {
    expect(() => parseAnime('<div class="clear berrors">нет такой страницы</div>', "x")).toThrow(
      NotFoundError,
    );
  });
  test("no title", () => {
    expect(() => parseAnime("<html>nothing</html>", "x")).toThrow(SiteParseError);
  });
  test("no episode list", () => {
    expect(() => parseAnime('<meta itemprop="name" content="Имя">', "x")).toThrow(SiteParseError);
    expect(() => parseEpisodeList("<p></p>", "x")).toThrow(SiteParseError);
  });
  test("episodes of another anime are ignored; headless buttons make an untitled group", () => {
    const html =
      '<h1 class="header_video allanimevideo anime_padding_for_title">Смотреть Икс все серии</h1>' +
      '<a href="/x/episode-1.html" class="short-btn black video the_hildi"><i>Икс </i>1 серия</a>' +
      '<a href="/y/episode-1.html" class="short-btn black video the_hildi"><i>Игрек </i>1 серия</a>' +
      '<div class="under_video_additional the_hildi">';
    const seasons = parseEpisodeList(html, "x");
    expect(seasons).toEqual([
      {
        title: "",
        episodes: [
          { path: "x/episode-1.html", number: 1, kind: "episode", label: "1 серия", watched: false },
        ],
      },
    ]);
  });
  test("a started episode carries the site's progress bar: progressPct, not watched (live markup, 2026-11-30)", () => {
    const btn = (n: number, cls: string, bar: string) =>
      '<a href="/x/season-2/episode-' +
      n +
      '.html" class="short-btn black video the_hildi' +
      cls +
      '">' +
      "<i>Икс 2 сезон </i>" +
      n +
      " серия" +
      bar +
      "</a>";
    const html =
      '<h1 class="header_video allanimevideo anime_padding_for_title">Смотреть Икс все серии</h1>' +
      btn(5, " this_anime_was_watched", "") +
      btn(
        6,
        " this_anime_was_watched",
        '<span class="a_dur_line"><span style="width: 62%; "></span></span>',
      ) +
      btn(9, "", "") +
      '<div class="under_video_additional the_hildi">';
    const eps = parseEpisodeList(html, "x")[0].episodes;
    expect(eps.map((e) => [e.number, e.watched, e.progressPct])).toEqual([
      [5, true, undefined],
      [6, false, 62],
      [9, false, undefined],
    ]);
  });
  test("the title falls back to the h1 and the poster to the slug", () => {
    const html =
      '<h1 class="header_video allanimevideo anime_padding_for_title">Смотреть Икс &amp; Ко все серии</h1>' +
      '<a href="/x/episode-1.html" class="short-btn black video the_hildi"><i>Икс </i>1 серия</a>';
    const a = parseAnime(html, "x");
    expect(a.title).toBe("Икс & Ко");
    expect(a.poster).toBe("https://gen.jut.su/uploads/animethumbs/anime_x.jpg");
    expect(a.genres).toEqual([]);
    expect(a.description).toBeUndefined();
    expect(a.years).toBeUndefined();
  });
  test("parseDescription on a page without the paragraph", () => {
    expect(parseDescription("<p>x</p>")).toBe("");
  });
});
