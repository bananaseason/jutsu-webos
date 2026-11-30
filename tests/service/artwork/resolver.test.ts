import { describe, expect, it } from "vitest";
import type { ArtworkQuery } from "../../../shared/types";
import type { Candidate } from "../../../service/src/artwork/match";
import { normalize } from "../../../service/src/artwork/match";
import { ProviderError } from "../../../service/src/artwork/providers";
import { resolveArtwork } from "../../../service/src/artwork/resolver";
import { cand, ranks } from "./helpers";

function world(ani: { [q: string]: Candidate[] }, kitsu: { [q: string]: Candidate[] } = {}) {
  const asked = { ani: [] as string[], kitsu: [] as string[], batches: 0 };
  return {
    asked,
    deps: {
      anilist: {
        searchBatch: async (qs: string[]) => {
          asked.batches++;
          asked.ani.push(...qs);
          return qs.map((q) => ani[normalize(q)] || []);
        },
      },
      kitsu: {
        search: async (q: string) => {
          asked.kitsu.push(q);
          return kitsu[normalize(q)] || [];
        },
      },
      deadline: Date.now() + 1e9,
      batchWindowMs: 1,
    },
  };
}

const q = (slug: string, title: string, extra: Partial<ArtworkQuery> = {}): ArtworkQuery => ({
  slug,
  title,
  ...extra,
});

describe("resolveArtwork", () => {
  it("matches several anime in one batched round; reports cover, banner, colour, source", async () => {
    const w = world({
      horimiya: ranks([cand(["Horimiya"], { id: "1", banner: "https://s4.anilist.co/b.jpg", year: 2021 })]),
      bleach: ranks([cand(["Bleach"], { id: "2", banner: "https://s4.anilist.co/b2.jpg" })]),
    });
    const art = await resolveArtwork(
      [
        q("horimiya", "Хоримия", { originalTitle: "Horimiya", years: [2021] }),
        q("bleach", "Блич", { originalTitle: "Bleach" }),
      ],
      w.deps,
    );
    expect(w.asked.batches).toBe(1);
    expect(art.horimiya).toMatchObject({ source: "anilist", banner: "https://s4.anilist.co/b.jpg" });
    expect(art.horimiya && art.horimiya.cover).toMatch(/^https:\/\/s4\.anilist\.co\//);
    expect(art.bleach && art.bleach.source).toBe("anilist");
  });

  it("no AniList bannerImage: the wide image comes from the matching Kitsu entry", async () => {
    const k = cand(["Bleach"], { id: "k1", banner: "https://media.kitsu.app/wide.jpg", year: 2004 });
    k.source = "kitsu";
    const w = world({ bleach: ranks([cand(["Bleach"], { id: "2", year: 2004 })]) }, { bleach: [k] });
    const art = await resolveArtwork([q("bleach", "Блич", { originalTitle: "Bleach" })], w.deps);
    expect(art.bleach).toMatchObject({ source: "anilist", banner: "https://media.kitsu.app/wide.jpg" });
    expect(w.asked.kitsu).toEqual(["Bleach"]);
  });

  it("a wrong Kitsu entry (other title) gives no banner, the AniList cover stays", async () => {
    const k = cand(["Naruto"], { banner: "https://media.kitsu.app/x.jpg" });
    const w = world({ bleach: ranks([cand(["Bleach"], { id: "2" })]) }, { bleach: [k] });
    const art = await resolveArtwork([q("bleach", "Блич", { originalTitle: "Bleach" })], w.deps);
    expect(art.bleach && art.bleach.banner).toBeUndefined();
    expect(art.bleach && art.bleach.cover).toBeTruthy();
  });

  it("a Kitsu failure while looking for a banner does not lose the AniList match", async () => {
    const w = world({ bleach: ranks([cand(["Bleach"])]) });
    w.deps.kitsu.search = async () => {
      throw new ProviderError("kitsu down");
    };
    const art = await resolveArtwork([q("bleach", "Блич", { originalTitle: "Bleach" })], w.deps);
    expect(art.bleach && art.bleach.source).toBe("anilist");
  });

  it("AniList has nothing: Kitsu is the source; nothing anywhere = null", async () => {
    const k = cand(["Obscure Show"], {
      id: "k9",
      banner: "https://media.kitsu.app/w.jpg",
      cover: "https://media.kitsu.app/p.jpg",
    });
    k.source = "kitsu";
    const w = world({}, { "obscure show": [k] });
    const art = await resolveArtwork(
      [
        q("obscure-show", "Неизвестное", { originalTitle: "Obscure Show" }),
        q("ghost", "Призрак", { originalTitle: "Ghost" }),
      ],
      w.deps,
    );
    expect(art["obscure-show"]).toEqual({
      source: "kitsu",
      cover: "https://media.kitsu.app/p.jpg",
      banner: "https://media.kitsu.app/w.jpg",
    });
    expect(art.ghost).toBeNull();
  });

  it("a provider failure leaves the slug out (retry soon), the others are decided", async () => {
    const w = world({ bleach: ranks([cand(["Bleach"], { banner: "b" })]) });
    const inner = w.deps.anilist.searchBatch;
    w.deps.anilist.searchBatch = async (qs: string[]) => {
      if (qs.indexOf("Boom") >= 0 && qs.length === 1) throw new ProviderError("429");
      return inner(qs);
    };
    // the two asks land in one batch → all fail; ask them in separate calls to show per-call isolation
    const failing = await resolveArtwork([q("boom", "Бум", { originalTitle: "Boom" })], w.deps);
    expect(Object.keys(failing)).toEqual([]);
    const fine = await resolveArtwork([q("bleach", "Блич", { originalTitle: "Bleach" })], w.deps);
    expect(Object.keys(fine)).toEqual(["bleach"]);
  });

  it("reads at most 5 anime pages per call for anime without an original title", async () => {
    const w = world({});
    let pages = 0;
    const items: ArtworkQuery[] = [];
    for (let i = 0; i < 8; i++) items.push(q("zz" + i, "Тест" + i));
    const art = await resolveArtwork(items, {
      ...w.deps,
      enrich: async () => {
        pages++;
        return { original: "Unknown Title", years: [2020] };
      },
    });
    expect(pages).toBe(5);
    expect(Object.keys(art).length).toBe(8);
  });

  it("enrich supplies the original title and years that decide the match", async () => {
    const w = world({
      "kusuriya no hitorigoto": ranks([
        cand(["Kusuriya no Hitorigoto"], { id: "9", year: 2023, banner: "b" }),
      ]),
    });
    const art = await resolveArtwork([q("apothecary", "Монолог фармацевта")], {
      ...w.deps,
      enrich: async () => ({ original: "Kusuriya no Hitorigoto", years: [2023] }),
    });
    expect(art.apothecary && art.apothecary.source).toBe("anilist");
  });
});
