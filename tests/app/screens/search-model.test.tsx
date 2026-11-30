import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AnimeCard, CatalogPage } from "../../../shared/types";
import {
  injectHubs,
  matchHubs,
  normalizeQuery,
  SearchController,
} from "../../../app/src/screens/search-model";
import type { SearchState } from "../../../app/src/screens/search-model";

const card = (slug: string, title = slug): AnimeCard => ({ slug, title, poster: "p" });
const page = (items: AnimeCard[], p = 1, hasMore = false): CatalogPage => ({ items, page: p, hasMore });

describe("hub aliases", () => {
  it("normalises case, ё and spaces", () => {
    expect(normalizeQuery("  Наруто  ШИППУДЕН ")).toBe("наруто шиппуден");
    expect(normalizeQuery("Ёжик")).toBe("ежик");
  });

  it("«наруто» (which the site cannot find) injects the hub first", () => {
    expect(matchHubs("Наруто").map((c) => c.slug)).toEqual(["naruuto"]);
    expect(matchHubs("наруто шиппуден").map((c) => c.slug)).toEqual(["naruuto"]);
    expect(matchHubs("naruto").map((c) => c.slug)).toEqual(["naruuto"]);
    expect(matchHubs("нар").map((c) => c.slug)).toEqual(["naruuto"]); // a prefix of a name
  });

  it("other hubs and non-matches", () => {
    expect(matchHubs("ван пис").map((c) => c.slug)).toEqual(["oneepiece"]);
    expect(matchHubs("драконий жемчуг")[0].slug).toBe("dragonball");
    expect(matchHubs("блич")).toEqual([]);
    expect(matchHubs("на")).toEqual([]); // two letters: too vague for a prefix match
    expect(matchHubs("")).toEqual([]);
  });

  it("the hub goes first and is not repeated when the site returned it too", () => {
    const out = injectHubs("ван пис", [card("x"), card("oneepiece", "Ван Пис"), card("y")]);
    expect(out.map((c) => c.slug)).toEqual(["oneepiece", "x", "y"]);
    expect(injectHubs("блич", [card("x")]).map((c) => c.slug)).toEqual(["x"]);
  });
});

describe("SearchController", () => {
  let calls: Array<{ q: string; page: number }>;
  let resolvers: Array<(p: CatalogPage) => void>;
  let rejecters: Array<(e: unknown) => void>;
  let states: SearchState[];
  let ctl: SearchController;

  const make = () =>
    new SearchController({
      fetch: (q, p) =>
        new Promise<CatalogPage>((res, rej) => {
          calls.push({ q, page: p });
          resolvers.push(res);
          rejecters.push(rej);
        }),
      onChange: (s) => states.push(s),
    });

  beforeEach(() => {
    vi.useFakeTimers();
    calls = [];
    resolvers = [];
    rejecters = [];
    states = [];
    ctl = make();
  });
  afterEach(() => {
    ctl.dispose();
    vi.useRealTimers();
  });

  it("searches once, 500 ms after the last key", async () => {
    ctl.setQuery("б");
    ctl.setQuery("бл");
    vi.advanceTimersByTime(300);
    ctl.setQuery("бли");
    vi.advanceTimersByTime(499);
    expect(calls).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(calls).toEqual([{ q: "бли", page: 1 }]);
    expect(ctl.state.status).toBe("loading");
  });

  it("a query shorter than 2 characters searches nothing and clears the results", async () => {
    ctl.setQuery("бл");
    vi.advanceTimersByTime(500);
    resolvers[0](page([card("a")]));
    await vi.advanceTimersByTimeAsync(0);
    expect(ctl.state.items).toHaveLength(1);
    ctl.setQuery("б");
    vi.advanceTimersByTime(2000);
    expect(calls).toHaveLength(1);
    expect(ctl.state.items).toEqual([]);
    expect(ctl.state.status).toBe("idle");
  });

  it("submit searches at once and cancels the pending debounce", () => {
    ctl.setQuery("блич");
    ctl.submit();
    expect(calls).toEqual([{ q: "блич", page: 1 }]);
    vi.advanceTimersByTime(1000);
    expect(calls).toHaveLength(1);
  });

  it("a dictated phrase replaces the query and searches", () => {
    ctl.setQuery("старое");
    ctl.submit("Ван Пис");
    expect(ctl.state.query).toBe("Ван Пис");
    expect(calls).toEqual([{ q: "Ван Пис", page: 1 }]);
  });

  it("drops a stale reply", async () => {
    ctl.submit("первый");
    ctl.submit("второй");
    resolvers[1](page([card("two")]));
    await vi.advanceTimersByTimeAsync(0);
    resolvers[0](page([card("one")]));
    await vi.advanceTimersByTimeAsync(0);
    expect(ctl.state.items.map((c) => c.slug)).toEqual(["two"]);
    expect(ctl.state.shown).toBe("второй");
  });

  it("injects the hub card for «наруто»", async () => {
    ctl.submit("наруто");
    resolvers[0](page([]));
    await vi.advanceTimersByTimeAsync(0);
    expect(ctl.state.status).toBe("ok");
    expect(ctl.state.items.map((c) => c.slug)).toEqual(["naruuto"]);
  });

  it("pages: loadMore appends without duplicates and stops at the end", async () => {
    ctl.submit("жизнь");
    resolvers[0](page([card("a"), card("b")], 1, true));
    await vi.advanceTimersByTimeAsync(0);
    ctl.loadMore();
    ctl.loadMore(); // already loading: ignored
    expect(calls).toEqual([
      { q: "жизнь", page: 1 },
      { q: "жизнь", page: 2 },
    ]);
    expect(ctl.state.loadingMore).toBe(true);
    resolvers[1](page([card("b"), card("c")], 2, false));
    await vi.advanceTimersByTimeAsync(0);
    expect(ctl.state.items.map((c) => c.slug)).toEqual(["a", "b", "c"]);
    expect(ctl.state.hasMore).toBe(false);
    ctl.loadMore();
    expect(calls).toHaveLength(2);
  });

  it("an error keeps the code for the error state; retry searches again", async () => {
    ctl.submit("блич");
    rejecters[0]({ code: "cloudflare" });
    await vi.advanceTimersByTimeAsync(0);
    expect(ctl.state.status).toBe("error");
    expect(ctl.state.error).toBe("cloudflare");
    ctl.retry();
    expect(calls).toHaveLength(2);
    expect(ctl.state.status).toBe("loading");
  });

  it("restores a remembered state", () => {
    const c = new SearchController({
      fetch: () => Promise.resolve(page([])),
      onChange: () => undefined,
      initial: { ...ctl.state, query: "блич", items: [card("a")], status: "ok", shown: "блич" },
    });
    expect(c.state.items).toHaveLength(1);
    c.dispose();
  });
});
