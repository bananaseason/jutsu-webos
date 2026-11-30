import "../setup";
import { beforeEach, describe, expect, it } from "vitest";
import { ArtCache, HIT_TTL_MS, MAX_ENTRIES, NULL_TTL_MS } from "../../../app/src/art/cache";
import { storage } from "../../../app/src/platform/storage";

const art = (n: number) => ({ source: "anilist" as const, cover: "https://s4.anilist.co/" + n + ".jpg" });
let t = 1_700_000_000_000;
const mk = () => new ArtCache(() => t);

beforeEach(() => {
  localStorage.clear();
  t = 1_700_000_000_000;
});

describe("ArtCache", () => {
  it("unknown, hit and none", () => {
    const c = mk();
    expect(c.get("a").state).toBe("unknown");
    c.set("a", art(1));
    c.set("b", null);
    expect(c.get("a")).toEqual({ state: "hit", art: art(1) });
    expect(c.get("b").state).toBe("none");
  });

  it("a hit lives 90 days, a null 7 days; then the slug is asked again", () => {
    const c = mk();
    c.set("hit", art(1));
    c.set("nil", null);
    t += NULL_TTL_MS - 1000;
    expect(c.get("nil").state).toBe("none");
    t += 2000;
    expect(c.get("nil").state).toBe("unknown");
    expect(c.get("hit").state).toBe("hit");
    t += HIT_TTL_MS - NULL_TTL_MS;
    expect(c.get("hit").state).toBe("unknown");
  });

  it("keeps at most 600 entries and drops the least recently used first", () => {
    const c = mk();
    for (let i = 0; i < MAX_ENTRIES; i++) {
      t += 1000;
      c.set("s" + i, art(i));
    }
    t += 120000;
    c.get("s0"); // touched: no longer the oldest
    t += 1000;
    c.set("new1", art(9001));
    expect(c.size()).toBe(MAX_ENTRIES);
    expect(c.get("s0").state).toBe("hit");
    expect(c.get("s1").state).toBe("unknown"); // the least recently used went
    expect(c.get("new1").state).toBe("hit");
  });

  it("persists under jutsu.art.v1 (debounced; flush writes at once) and reloads", () => {
    const c = mk();
    c.set("a", art(1));
    expect(localStorage.getItem("jutsu.art.v1")).toBeNull();
    c.flush();
    const raw = JSON.parse(localStorage.getItem("jutsu.art.v1") as string);
    expect(raw.a).toMatchObject({ a: art(1), t });
    const again = mk();
    expect(again.get("a").state).toBe("hit");
  });

  it("survives broken storage content", () => {
    localStorage.setItem("jutsu.art.v1", "{not json");
    expect(storage.getArt()).toBeNull();
    expect(mk().get("a").state).toBe("unknown");
    localStorage.setItem("jutsu.art.v1", JSON.stringify({ a: { a: "garbage" } }));
    expect(mk().get("a").state).toBe("unknown");
  });
});
