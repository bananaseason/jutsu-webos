import { describe, expect, it } from "vitest";
import type { Home, QueueItem } from "../../../shared/types";
import {
  cacheMatches,
  composeHome,
  heroMeta,
  nearestByX,
  neighbourSlot,
  uniqueIds,
} from "../../../app/src/screens/home-model";

const q = (slug: string, pct: number): QueueItem => ({
  slug,
  title: slug.toUpperCase(),
  episodePath: slug + "/episode-1.html",
  episodeLabel: "1 серия",
  poster: "p",
  progressPct: pct,
  number: 1,
});

const home = (queue: QueueItem[], loggedIn = true): Home => ({
  loggedIn,
  queue,
  newEpisodes: [{ slug: "n", title: "N", label: "2 серия", episodePath: "n/episode-2.html" }],
  recommendations: [{ slug: "r", title: "R", poster: "p" }],
});

describe("composeHome (PRODUCT D1)", () => {
  it("the hero is the first item with progress; the other started items form «Продолжить»", () => {
    const rows = composeHome(home([q("a", 0), q("b", 40), q("c", 0), q("d", 80), q("e", 5)]));
    expect(rows.hero?.slug).toBe("b");
    expect(rows.continueItems.map((x) => x.slug)).toEqual(["d", "e"]);
    expect(rows.queueItems.map((x) => x.slug)).toEqual(["a", "c"]);
    expect(rows.anonymous).toBe(false);
    expect(rows.emptyQueue).toBe(false);
    expect(rows.newEpisodes).toHaveLength(1);
    expect(rows.recommendations).toHaveLength(1);
  });

  it("no started item: no hero and no «Продолжить», everything is «На очереди»", () => {
    const rows = composeHome(home([q("a", 0), q("b", 0)]));
    expect(rows.hero).toBeNull();
    expect(rows.continueItems).toEqual([]);
    expect(rows.queueItems).toHaveLength(2);
  });

  it("a single started item is the hero alone", () => {
    const rows = composeHome(home([q("a", 12)]));
    expect(rows.hero?.slug).toBe("a");
    expect(rows.continueItems).toEqual([]);
    expect(rows.queueItems).toEqual([]);
  });

  it("empty queue of an account: the empty card (US-22), new episodes and recommendations stay", () => {
    const rows = composeHome(home([]));
    expect(rows.emptyQueue).toBe(true);
    expect(rows.anonymous).toBe(false);
    expect(rows.hero).toBeNull();
    expect(rows.newEpisodes).toHaveLength(1);
  });

  it("anonymous (D4): only new episodes and recommendations, plus the sign-in call to action", () => {
    const rows = composeHome(home([q("a", 50)], false));
    expect(rows.anonymous).toBe(true);
    expect(rows.emptyQueue).toBe(false);
    expect(rows.hero).toBeNull();
    expect(rows.continueItems).toEqual([]);
    expect(rows.queueItems).toEqual([]);
    expect(rows.newEpisodes).toHaveLength(1);
  });
});

describe("home helpers", () => {
  it("the cache fronts only the same kind of visitor", () => {
    expect(cacheMatches(home([]), true)).toBe(true);
    expect(cacheMatches(home([], false), true)).toBe(false);
    expect(cacheMatches(null, false)).toBe(false);
  });

  it("uniqueIds keeps ids stable and unique", () => {
    expect(uniqueIds("h-q", ["a", "b", "a", "a"])).toEqual(["h-q-a", "h-q-b", "h-q-a-2", "h-q-a-3"]);
  });
});

describe("hero meta (US-3)", () => {
  it("«Сезон 1 · Серия 14» instead of the site's label", () => {
    expect(heroMeta({ ...q("a", 40), season: 1, number: 14, episodeLabel: "14 серия (1 сезон)" })).toBe(
      "Сезон 1 · Серия 14",
    );
  });
  it("without a season: «Серия 14»; without a parsed number: the site's label", () => {
    expect(heroMeta({ ...q("a", 40), number: 14 })).toBe("Серия 14");
    expect(heroMeta({ ...q("a", 40), number: 0, episodeLabel: "Фильм" })).toBe("Фильм");
  });
  it("adds the minutes left when the length is known", () => {
    expect(heroMeta({ ...q("a", 50), season: 2, number: 3 }, 1440)).toBe(
      "Сезон 2 · Серия 3 · Осталось 12 мин",
    );
    expect(heroMeta({ ...q("a", 0), season: 2, number: 3 }, 1440)).toBe("Сезон 2 · Серия 3");
  });
});

describe("page-order walk of Home", () => {
  const slots = [{ sel: ".a" }, { sel: ".b" }, { sel: ".c" }];
  it("Up/Down go to the neighbouring stop; the ends fall through", () => {
    expect(neighbourSlot(slots, 1, "up")?.sel).toBe(".a");
    expect(neighbourSlot(slots, 1, "down")?.sel).toBe(".c");
    expect(neighbourSlot(slots, 0, "up")).toBeNull();
    expect(neighbourSlot(slots, 2, "down")).toBeNull();
  });
  it("picks the tile nearest in x", () => {
    expect(nearestByX([100, 300, 500], 340)).toBe(1);
    expect(nearestByX([], 10)).toBe(-1);
  });
});
