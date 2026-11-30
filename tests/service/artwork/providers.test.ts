import { describe, expect, it } from "vitest";
import type { RequestOptions, Response } from "../../../service/src/net/http";
import {
  AniListClient,
  KitsuClient,
  ProviderError,
  RateLimiter,
  SearchBatcher,
  buildBatchQuery,
  parseAniList,
  parseKitsu,
  retryAfterMs,
} from "../../../service/src/artwork/providers";
import { fakeClock } from "./helpers";

const media = (id: number, romaji: string, extra: object = {}) => ({
  id,
  format: "TV",
  episodes: 12,
  seasonYear: 2021,
  title: { romaji, english: null, native: null },
  synonyms: [],
  coverImage: { extraLarge: "https://s4.anilist.co/x" + id + ".jpg", large: null, color: "#e4a15d" },
  bannerImage: null,
  ...extra,
});

type Reply = { status?: number; headers?: { [k: string]: string }; json?: unknown; raw?: string };
function fakeRequest(replies: Reply[] | ((o: RequestOptions, n: number) => Reply)) {
  const calls: RequestOptions[] = [];
  const request = async (o: RequestOptions): Promise<Response> => {
    calls.push(o);
    const r =
      typeof replies === "function"
        ? replies(o, calls.length)
        : replies[Math.min(calls.length - 1, replies.length - 1)];
    return {
      status: r.status || 200,
      headers: { ...(r.headers || {}) },
      body: Buffer.from(r.raw !== undefined ? r.raw : JSON.stringify(r.json === undefined ? {} : r.json)),
      url: o.url,
      setCookies: [],
    };
  };
  return { request, calls };
}

/** answers each aliased search of a batch from `byQuery` */
function aniListServer(byQuery: { [q: string]: object[] }) {
  return (o: RequestOptions): Reply => {
    const body = JSON.parse(String(o.body)) as { variables: { [k: string]: string } };
    const data: { [k: string]: object } = {};
    Object.keys(body.variables).forEach(
      (k) => (data["q" + k.slice(1)] = { media: byQuery[body.variables[k]] || [] }),
    );
    return { json: { data } };
  };
}

describe("buildBatchQuery", () => {
  it("one aliased Page per search, one variable each", () => {
    const q = buildBatchQuery(3);
    expect(q).toContain("query ($s0: String, $s1: String, $s2: String)");
    expect(q).toContain("q2: Page(page: 1, perPage: 8) { media(search: $s2, type: ANIME)");
    expect(q).toContain("bannerImage");
    expect(q).toContain("coverImage { extraLarge large color }");
  });
});

describe("AniListClient.searchBatch", () => {
  it("POSTs JSON to graphql.anilist.co and parses each alias", async () => {
    const f = fakeRequest(
      aniListServer({
        horimiya: [media(1, "Horimiya", { bannerImage: "https://s4.anilist.co/b1.jpg" })],
        bleach: [media(2, "Bleach")],
      }),
    );
    const c = new AniListClient({ request: f.request, clock: fakeClock() });
    const out = await c.searchBatch(["horimiya", "bleach", "nothing"], Date.now() + 1e9);
    expect(f.calls.length).toBe(1);
    expect(f.calls[0].url).toBe("https://graphql.anilist.co");
    expect(f.calls[0].method).toBe("POST");
    expect((f.calls[0].headers || {})["Content-Type"]).toBe("application/json");
    expect(out[0][0]).toMatchObject({
      id: "1",
      cover: "https://s4.anilist.co/x1.jpg",
      banner: "https://s4.anilist.co/b1.jpg",
      color: "#e4a15d",
      year: 2021,
      episodes: 12,
    });
    expect(out[1][0].banner).toBeUndefined();
    expect(out[2]).toEqual([]);
  });

  it("429: waits Retry-After on the clock, then succeeds", async () => {
    const clock = fakeClock();
    const f = fakeRequest([
      { status: 429, headers: { "retry-after": "7" } },
      aniListServer({ a: [media(1, "A")] })({
        body: JSON.stringify({ variables: { s0: "a" } }),
      } as RequestOptions),
    ]);
    const c = new AniListClient({ request: f.request, clock });
    const out = await c.searchBatch(["a"], clock.t + 60000);
    expect(f.calls.length).toBe(2);
    expect(clock.slept).toEqual([7000]);
    expect(out[0][0].id).toBe("1");
  });

  it("429 whose Retry-After is past the deadline fails at once, without sleeping", async () => {
    const clock = fakeClock();
    const f = fakeRequest([{ status: 429, headers: { "retry-after": "60" } }]);
    const c = new AniListClient({ request: f.request, clock });
    await expect(c.searchBatch(["a"], clock.t + 20000)).rejects.toBeInstanceOf(ProviderError);
    expect(clock.slept).toEqual([]);
    expect(f.calls.length).toBe(1);
    // the block stays: the next call in that window does not even try
    await expect(c.searchBatch(["a"], clock.t + 20000)).rejects.toThrow(/rate limited/);
    expect(f.calls.length).toBe(1);
  });

  it("5xx and network errors are retried with a short backoff, then reported", async () => {
    const clock = fakeClock();
    const ok = aniListServer({ a: [media(1, "A")] })({
      body: JSON.stringify({ variables: { s0: "a" } }),
    } as RequestOptions);
    const f = fakeRequest([{ status: 502 }, ok]);
    const c = new AniListClient({ request: f.request, clock });
    expect((await c.searchBatch(["a"], clock.t + 60000))[0][0].id).toBe("1");
    expect(clock.slept).toEqual([500]);
    const bad = new AniListClient({
      request: async () => {
        throw new Error("ECONNRESET");
      },
      clock: fakeClock(),
    });
    await expect(bad.searchBatch(["a"], Date.now() + 1e6)).rejects.toThrow(/ECONNRESET/);
  });

  it("a 4xx, invalid JSON or an answer without data is a ProviderError", async () => {
    const mk = (r: Reply) => new AniListClient({ request: fakeRequest([r]).request, clock: fakeClock() });
    await expect(
      mk({ status: 400, json: { errors: [{ message: "bad" }] } }).searchBatch(["a"], 1e15),
    ).rejects.toThrow(/status 400/);
    await expect(mk({ raw: "<html>" }).searchBatch(["a"], 1e15)).rejects.toThrow(/invalid JSON/);
    await expect(
      mk({ json: { errors: [{ message: "Too many" }] } }).searchBatch(["a"], 1e15),
    ).rejects.toThrow(/Too many/);
  });

  it("an alias whose Page is null yields no candidates", async () => {
    const f = fakeRequest([{ json: { data: { q0: null, q1: { media: [media(5, "E")] } } } }]);
    const out = await new AniListClient({ request: f.request, clock: fakeClock() }).searchBatch(
      ["x", "e"],
      1e15,
    );
    expect(out[0]).toEqual([]);
    expect(out[1][0].id).toBe("5");
  });
});

describe("RateLimiter", () => {
  it("lets 28 through at once and the 29th waits for the oldest stamp to age out", async () => {
    const clock = fakeClock();
    const rl = new RateLimiter(28, clock);
    for (let i = 0; i < 28; i++) await rl.wait(clock.t + 1e9);
    expect(clock.slept).toEqual([]);
    clock.t += 1000;
    await rl.wait(clock.t + 1e9);
    expect(clock.slept).toEqual([59000]);
  });
  it("rejects at once when the next slot is after the deadline", async () => {
    const clock = fakeClock();
    const rl = new RateLimiter(1, clock);
    await rl.wait(clock.t + 1000);
    await expect(rl.wait(clock.t + 1000)).rejects.toBeInstanceOf(ProviderError);
  });
  it("retryAfterMs reads seconds, defaults to 60", () => {
    expect(retryAfterMs("3")).toBe(3000);
    expect(retryAfterMs(undefined)).toBe(60000);
    expect(retryAfterMs("soon")).toBe(60000);
  });
});

describe("SearchBatcher", () => {
  it("batches concurrent searches ≤ 10 per request and sends a repeated query once", async () => {
    const f = fakeRequest(aniListServer({}));
    const client = new AniListClient({ request: f.request, clock: fakeClock() });
    const b = new SearchBatcher(client, Date.now() + 1e9, 1);
    const qs: string[] = [];
    for (let i = 0; i < 25; i++) qs.push("title " + i);
    const all = qs.concat(["Title 3", "title 4"]); // normalised duplicates
    const res = await Promise.all(all.map((q) => b.search(q)));
    expect(res.length).toBe(27);
    expect(b.requests).toBe(3);
    const sizes = f.calls.map(
      (c) => Object.keys((JSON.parse(String(c.body)) as { variables: object }).variables).length,
    );
    expect(sizes).toEqual([10, 10, 5]);
  });
  it("a failing request rejects every waiter of that batch only", async () => {
    let n = 0;
    const f = fakeRequest(() =>
      ++n === 1 ? { status: 400, json: {} } : { json: { data: { q0: { media: [] } } } },
    );
    const client = new AniListClient({ request: f.request, clock: fakeClock() });
    const b = new SearchBatcher(client, Date.now() + 1e9, 1);
    const first = Array.from({ length: 10 }, (_v, i) =>
      b.search("a" + i).then(
        () => "ok",
        () => "err",
      ),
    );
    await new Promise((r) => setTimeout(r, 20));
    const later = b.search("z").then(
      () => "ok",
      () => "err",
    );
    expect(await Promise.all(first)).toEqual(Array(10).fill("err"));
    expect(await later).toBe("ok");
  });
});

describe("parse", () => {
  it("parseAniList: official titles first then synonyms, cover falls back to large", () => {
    const [c] = parseAniList([
      {
        id: 7,
        title: { romaji: "R", english: "E", native: "N" },
        synonyms: ["Син", ""],
        coverImage: { large: "L" },
        seasonYear: 2020,
      } as never,
    ]);
    expect(c.titles).toEqual(["R", "E", "N", "Син"]);
    expect(c.synonyms).toEqual(["Син"]);
    expect(c.cover).toBe("L");
    expect(c.rank).toBe(0);
  });
  it("parseKitsu: poster = cover, Kitsu's cover image = banner", () => {
    const [c] = parseKitsu({
      data: [
        {
          id: "42",
          attributes: {
            canonicalTitle: "Horimiya",
            titles: { en: "Horimiya", en_jp: "Horimiya" },
            posterImage: { original: "https://media.kitsu.app/p.jpg" },
            coverImage: { large: "https://media.kitsu.app/c.jpg" },
            startDate: "2021-01-10",
            episodeCount: 13,
            subtype: "TV",
          },
        },
      ],
    });
    expect(c).toMatchObject({
      source: "kitsu",
      id: "42",
      cover: "https://media.kitsu.app/p.jpg",
      banner: "https://media.kitsu.app/c.jpg",
      year: 2021,
      episodes: 13,
      format: "TV",
    });
  });
  it("KitsuClient.search encodes the text filter", async () => {
    const f = fakeRequest([{ json: { data: [] } }]);
    await new KitsuClient({ request: f.request, clock: fakeClock() }).search("Kaguya-sama & co", 1e15);
    expect(f.calls[0].url).toBe(
      "https://kitsu.io/api/edge/anime?filter%5Btext%5D=Kaguya-sama%20%26%20co&page%5Blimit%5D=8",
    );
  });
});
