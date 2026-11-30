import { describe, expect, test } from "vitest";
import {
  SiteParseError,
  parseCatalog,
  parseCatalogCards,
  parseFilters,
  parseNextPage,
} from "../../../service/src/site";
import { fixture } from "./helpers";

describe("parseCatalog", () => {
  test("the catalogue page: cards in document order", () => {
    const page = parseCatalog(fixture("catalog_page1.html"), 1);
    expect(page.page).toBe(1);
    expect(page.items.map((i) => i.slug)).toEqual([
      "shingekii-no-kyojin",
      "fullmeetal-alchemist",
      "onepuunchman",
      "kime-no-yaiba",
      "boku-hero-academia",
      "sword-arts-online",
    ]);
    expect(page.items[0]).toEqual({
      slug: "shingekii-no-kyojin",
      title: "Атака титанов",
      poster: "https://gen.jut.su/uploads/animethumbs/anime_shingeki-no-kyojin.jpg",
      ongoing: false,
      info: "4 сезона, 89 серий, 2 фильма",
      year: 2013,
    });
    expect(page.hasMore).toBe(false); // fewer than 30 in this trimmed fixture
  });

  test("a search answer: ongoing flag, counts as the site writes them", () => {
    const page = parseCatalog(fixture("search_van_pis.html"), 2);
    expect(page.page).toBe(2);
    expect(page.items.length).toBe(9);
    expect(page.items[0]).toMatchObject({
      slug: "oneepiece",
      title: "Ван Пис",
      ongoing: true,
      info: "1180 серий, 14 фильмов",
      year: 1999,
    });
    expect(page.items.filter((i) => i.ongoing).length).toBe(1);
    expect(page.items[1].info).toBe("12 серий");
  });

  test("a filtered browse answer", () => {
    const items = parseCatalog(fixture("catalog_browse.html"), 1).items;
    expect(items.map((i) => i.year)).toEqual([2025, 2015, 2020, 2019, 2006, 2024]);
    expect(items[2].ongoing).toBe(true);
  });

  test("empty search: no items, no more", () => {
    expect(parseCatalog("empty", 1)).toEqual({ items: [], page: 1, hasMore: false });
    expect(parseCatalog("  empty\n", 3)).toEqual({ items: [], page: 3, hasMore: false });
    expect(parseCatalog("", 1).items).toEqual([]);
  });

  test("a full page of 30 means there may be more", () => {
    const block =
      /<div class="all_anime_global[^"]*" id="anime_fs_\d+">[\s\S]*?<span class="the_invis"><a[^>]*>[^<]*<\/a><\/span><\/div>/.exec(
        fixture("catalog_browse.html"),
      )![0];
    const full = parseCatalog(block.repeat(30), 1);
    expect(full.items.length).toBe(30);
    expect(full.hasMore).toBe(true);
    expect(parseCatalog(block.repeat(29), 1).hasMore).toBe(false);
  });

  test("the «Мои аниме» class marks inMyList", () => {
    const html = fixture("catalog_browse.html").replace(
      'class="all_anime_global ',
      'class="all_anime_global this_anime_is_viewed ',
    );
    const items = parseCatalogCards(html);
    expect(items[0].inMyList).toBe(true);
    expect(items[1].inMyList).toBeUndefined();
    expect(parseCatalogCards(fixture("catalog_browse.html")).some((i) => i.inMyList)).toBe(false);
  });

  test("a block without a name is skipped; a missing image falls back to the slug", () => {
    const html =
      '<div class="all_anime_global" id="anime_fs_1"><a href="/a-b/"><div class="aaname">Имя &amp; Ко</div><span class="the_invis">' +
      '<div class="all_anime_global" id="anime_fs_2"><a href="/c-d/"><div class="aablock"></div><span class="the_invis">';
    expect(parseCatalogCards(html)).toEqual([
      {
        slug: "a-b",
        title: "Имя & Ко",
        poster: "https://gen.jut.su/uploads/animethumbs/anime_a-b.jpg",
        ongoing: false,
      },
    ]);
  });
});

describe("parseNextPage", () => {
  test("the «Вперед» link of the full catalogue page", () => {
    expect(parseNextPage(fixture("catalog_page1.html"))).toBe(2);
    expect(parseNextPage(fixture("catalog_browse.html"))).toBeNull();
  });
});

describe("parseFilters", () => {
  const f = parseFilters(fixture("catalog_page1.html"));

  test("the four blocks", () => {
    expect(f.genres.length).toBe(12);
    expect(f.types.length).toBe(19);
    expect(f.years.length).toBe(8);
    expect(f.orders.length).toBe(5);
    expect(f.genres[0]).toEqual({ key: "adventure", label: "Приключения" });
    expect(f.types.map((t) => t.key).slice(0, 3)).toEqual(["fighting", "vampire", "military"]);
    expect(f.years[0]).toEqual({ key: "ongoing", label: "Онгоинг" });
    expect(f.years[f.years.length - 1]).toEqual({ key: "before2000", label: "до 2000" });
  });

  test("the site's default order is named «rating»", () => {
    expect(f.orders.map((o) => o.key)).toEqual(["rating", "name", "count", "date", "add"]);
    expect(f.orders[0].label).toBe("По рейтингу");
  });

  test("keys are safe for browsePath", () => {
    for (const o of f.genres.concat(f.types, f.years, f.orders))
      expect(/^[a-z0-9-]+$/.test(o.key), o.key).toBe(true);
  });

  test("the panel is gone: SiteParseError", () => {
    expect(() => parseFilters("<html></html>")).toThrow(SiteParseError);
  });
});
