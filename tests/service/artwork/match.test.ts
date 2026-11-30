import { describe, expect, it } from "vitest";
import {
  bestMatch,
  normalize,
  queries,
  ranked,
  score,
  slugTitle,
  titleScore,
  titlesOf,
  yearConflict,
} from "../../../service/src/artwork/match";
import type { AnimeInfo } from "../../../service/src/artwork/match";
import { cand, ranks } from "./helpers";

const anime = (over: Partial<AnimeInfo> = {}): AnimeInfo => ({
  slug: "x",
  titleRu: "Тест",
  aliases: [],
  ...over,
});

describe("normalize / queries / slugTitle", () => {
  it("casefolds, drops punctuation and symbols, keeps every script", () => {
    expect(normalize("  Dr. STONE: NEW WORLD ")).toBe("dr stone new world");
    expect(normalize("Ёжик в тумане!")).toBe("ежик в тумане");
    expect(normalize("Kaguya-sama ~Love is War~")).toBe("kaguya sama love is war");
    expect(normalize("チェンソーマン")).toBe("チェンソーマン");
    expect(normalize("SPY×FAMILY")).toBe("spy family");
    expect(normalize("Mob_Psycho 100")).toBe("mob_psycho 100");
  });
  it("queries: original, Russian, aliases; duplicates by normal form dropped", () => {
    expect(
      queries(anime({ titleEn: "Horimiya", titleRu: "Хоримия", aliases: ["HORIMIYA!", "Hori"] })),
    ).toEqual(["Horimiya", "Хоримия", "Hori"]);
  });
  it("slugTitle: romaji words, empty when unreadable", () => {
    expect(slugTitle("yozakura-san-chi")).toBe("yozakura san chi");
    expect(slugTitle("ab")).toBe("");
    expect(slugTitle("12345")).toBe("");
  });
});

describe("titleScore", () => {
  it("short queries are compared as a whole (no partial match)", () => {
    expect(titleScore("one", ["one piece"])).toBeLessThan(60);
    expect(titleScore("one piece", ["one piece"])).toBe(100);
  });
  it("is 0 for an empty query", () => {
    expect(titleScore("!!!", ["x"])).toBe(0);
  });
});

describe("score", () => {
  const base = cand(["Horimiya"], { episodes: 13, year: 2021 });
  it("loses 1.5 per rank", () => {
    const a = anime({ titleEn: "Horimiya" });
    expect(score(a, { ...base, rank: 2 })).toBeCloseTo(97, 5);
  });
  it("penalises a candidate far longer (15) or far shorter (5) than the site's episode count", () => {
    const a = anime({ titleEn: "Horimiya", episodeCount: 5 });
    expect(score(a, { ...base, episodes: 100 })).toBe(85);
    expect(score(a, { ...base, episodes: 1 })).toBe(95);
    expect(score(a, { ...base, episodes: 6 })).toBe(100);
  });
  it("penalises a year outside the site's years ± 1", () => {
    const a = anime({ titleEn: "Horimiya" });
    expect(score(a, base, { years: [2021] })).toBe(100);
    expect(score(a, base, { years: [2020] })).toBe(100);
    expect(score(a, base, { years: [2018, 2019] })).toBe(88);
    expect(yearConflict(base, [])).toBe(false);
    expect(yearConflict({ ...base, year: undefined }, [1999])).toBe(false);
  });
  it("kind selects official titles or synonyms only", () => {
    const c = cand(["Shingeki no Kyojin", "Attack on Titan"], { synonyms: ["Атака титанов"] });
    expect(titlesOf(c, "official")).toEqual(["Shingeki no Kyojin", "Attack on Titan"]);
    expect(titlesOf(c, "synonyms")).toEqual(["Атака титанов"]);
    const a = anime({ titleRu: "Атака титанов" });
    expect(score(a, c, { kind: "official" })).toBeLessThan(30);
    expect(score(a, c, { kind: "synonyms" })).toBe(100);
  });
});

describe("bestMatch", () => {
  it("returns the best candidate that has a cover; nothing under minScore", () => {
    const a = anime({ titleEn: "Bleach" });
    const list = ranks([cand(["Bleach"], { cover: undefined }), cand(["Bleach: Sennen Kessen-hen"])]);
    expect(ranked(a, list).length).toBe(1);
    const hit = bestMatch(a, list);
    expect(hit && hit.cand.titles[0]).toBe("Bleach: Sennen Kessen-hen");
    expect(bestMatch(anime({ titleEn: "Naruto" }), ranks([cand(["Bleach"])]))).toBeNull();
  });
  it("ambiguity gap: a close runner-up means no decision, unless the best is practically exact", () => {
    const a = anime({ titleEn: "Haikyuu" });
    const close = [cand(["Haikyuu!! Season 2"]), cand(["Haikyuu!! Season 3"])];
    expect(bestMatch(a, close, { minScore: 80, ambiguityGap: 3 })).toBeNull();
    expect(bestMatch(a, close, { minScore: 80 })).not.toBeNull();
    const exact = [cand(["Haikyuu"]), cand(["Haikyuu"])];
    expect(bestMatch(a, exact, { minScore: 80, ambiguityGap: 3 })).not.toBeNull();
  });
});
