import { describe, expect, it } from "vitest";
import type { AnimeInfo, Candidate } from "../../../service/src/artwork/match";
import { matchAniList } from "../../../service/src/artwork/matcher";
import { normalize } from "../../../service/src/artwork/match";
import { cand, ranks } from "./helpers";

/** a canned AniList: normalised query → candidates; records what was asked */
function fakeSearch(table: { [q: string]: Candidate[] }) {
  const asked: string[] = [];
  const search = async (q: string): Promise<Candidate[]> => {
    asked.push(q);
    return table[normalize(q)] || [];
  };
  return { search, asked };
}

const aot = (over: Partial<Candidate> = {}): Candidate =>
  cand(["Shingeki no Kyojin", "Attack on Titan", "進撃の巨人"], {
    id: "16498",
    year: 2013,
    episodes: 25,
    synonyms: ["Атака титанов", "L'Attaque des Titans"],
    ...over,
  });
const info = (over: Partial<AnimeInfo> = {}): AnimeInfo => ({
  slug: "shingekii-no-kyojin",
  titleRu: "Атака титанов",
  aliases: [],
  ...over,
});

describe("matchAniList strategies", () => {
  it("original: the site's original title against the official titles", async () => {
    const f = fakeSearch({ "shingeki no kyojin": ranks([aot()]) });
    const r = await matchAniList(info({ titleEn: "Shingeki no Kyojin" }), f.search, {
      originals: ["Shingeki no Kyojin"],
    });
    expect(r && r.strategy).toBe("original");
    expect(r && r.cand.id).toBe("16498");
    expect(f.asked).toEqual(["Shingeki no Kyojin"]);
  });

  it("fuzzy: only a synonym is close enough", async () => {
    const f = fakeSearch({ "attaque des titans": ranks([aot()]) });
    const r = await matchAniList(info({ titleEn: "Attaque des Titans" }), f.search, {
      originals: ["Attaque des Titans"],
    });
    expect(r && r.strategy).toBe("fuzzy");
  });

  it("slug: no original known; a close slug is accepted on the stricter score", async () => {
    const f = fakeSearch({ "shingekii no kyojin": ranks([aot()]) });
    const r = await matchAniList(info(), f.search);
    expect(r && r.strategy).toBe("slug");
    expect(r && r.score).toBeGreaterThanOrEqual(88);
  });

  it("slug: a runner-up as good as the best makes it ambiguous, the Russian title then decides", async () => {
    const two = ranks([
      cand(["Mushoku Tensei: Isekai Ittara Honki Dasu Part Two the Complete Collection"], {
        id: "1",
        year: 2021,
      }),
      cand(["Mushoku Tensei: Isekai Ittara Honki Dasu Part Three the Complete Collection"], {
        id: "2",
        year: 2021,
      }),
    ]);
    const f = fakeSearch({ "mushoku tensei isekai ittara honki dasu": two });
    const r = await matchAniList(
      { slug: "mushoku-tensei-isekai-ittara-honki-dasu", titleRu: "Реинкарнация безработного", aliases: [] },
      f.search,
    );
    expect(r).toBeNull();
    expect(f.asked.length).toBe(2); // the slug, then the Russian title
  });

  it("synonym: the Russian title found against AniList's fan titles, original unknown and slug useless", async () => {
    const f = fakeSearch({ "атака титанов": ranks([aot()]) });
    const r = await matchAniList(info({ slug: "ab" }), f.search);
    expect(r && r.strategy).toBe("synonym");
    expect(f.asked).toEqual(["Атака титанов"]);
  });

  it("the release year rejects the 1999 series for the 2011 one", async () => {
    const old = cand(["Hunter x Hunter"], { id: "136", year: 1999, episodes: 62 });
    const a: AnimeInfo = {
      slug: "hunter-x-hunter",
      titleRu: "Хантер х Хантер",
      titleEn: "Hunter x Hunter",
      aliases: [],
      episodeCount: 148,
    };
    const fresh = cand(["Hunter x Hunter"], { id: "11061", year: 2011, episodes: 148 });
    const found = fakeSearch({ "hunter x hunter": ranks([old, fresh]) });
    const r = await matchAniList(a, found.search, { originals: ["Hunter x Hunter"], years: [2011] });
    expect(r && r.cand.id).toBe("11061");
  });

  it("an entry far longer than the whole site listing loses to the one that fits", async () => {
    const f = fakeSearch({
      naruto: ranks([
        cand(["Naruto"], { id: "long", episodes: 220 }),
        cand(["Naruto"], { id: "fits", episodes: 12 }),
      ]),
    });
    const a = info({ slug: "naruuto", titleEn: "Naruto", titleRu: "Наруто", episodeCount: 12 });
    const r = await matchAniList(a, f.search, { originals: ["Naruto"] });
    expect(r && r.cand.id).toBe("fits");
  });

  it("enrich: after the slug failed and nothing is known, the page's original title and years are used once", async () => {
    const f = fakeSearch({
      "kusuriya no hitorigoto": ranks([cand(["Kusuriya no Hitorigoto"], { id: "9", year: 2023 })]),
    });
    let calls = 0;
    const r = await matchAniList(
      { slug: "apothecary", titleRu: "Монолог фармацевта", aliases: [] },
      f.search,
      {
        enrich: async () => {
          calls++;
          return { original: "Kusuriya no Hitorigoto", years: [2023] };
        },
      },
    );
    expect(calls).toBe(1);
    expect(r && r.strategy).toBe("original");
  });

  it("enrich is not called when an original title is known, and failing enrich falls through to Russian", async () => {
    const f = fakeSearch({});
    let calls = 0;
    await matchAniList(info({ titleEn: "Nope" }), f.search, {
      originals: ["Nope"],
      enrich: async () => {
        calls++;
        return null;
      },
    });
    expect(calls).toBe(0);
    const g = fakeSearch({});
    const r = await matchAniList(info({ slug: "ab" }), g.search, { enrich: async () => null });
    expect(r).toBeNull();
    expect(g.asked).toEqual(["Атака титанов"]);
  });

  it("a provider failure propagates", async () => {
    await expect(
      matchAniList(info(), async () => {
        throw new Error("boom");
      }),
    ).rejects.toThrow("boom");
  });
});
