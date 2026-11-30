import { readFileSync } from "fs";
import { join } from "path";
import * as http from "http";
import { afterAll, describe, expect, it } from "vitest";
import { createHandlers } from "../../service/src/handlers";
import { JutsuClient } from "../../service/src/jutsu";
import { encodeCp1251 } from "../../service/src/net/cp1251";
import { StreamProxy, isAllowedImage } from "../../service/src/net/proxy";
import { Throttle } from "../../service/src/net/throttle";
import { normalize } from "../../service/src/artwork/match";
import { cand, ranks } from "./artwork/helpers";

const fx = (name: string): string => readFileSync(join(__dirname, "../fixtures/site", name), "utf8");

function setup(opts: { pages?: { [url: string]: string } } = {}) {
  const pageCalls: string[] = [];
  const batches: string[][] = [];
  const table: { [q: string]: ReturnType<typeof ranks> } = {
    "shingeki no kyojin": ranks([
      cand(["Shingeki no Kyojin", "Attack on Titan"], {
        id: "16498",
        banner: "https://s4.anilist.co/b.jpg",
        year: 2013,
        episodes: 25,
      }),
    ]),
  };
  const proxy = new StreamProxy();
  const h = createHandlers({
    proxy,
    anilist: {
      searchBatch: async (qs: string[]) => {
        batches.push(qs);
        return qs.map((q) => table[normalize(q)] || []);
      },
    },
    kitsu: { search: async () => [] },
    makeClient: (s, ua) =>
      new JutsuClient(s, ua, {
        throttle: new Throttle(0),
        sleep: () => Promise.resolve(),
        backoffMs: 0,
        request: async (o) => {
          pageCalls.push(o.url);
          const body = (opts.pages || {})[o.url.replace("https://jut.su", "")];
          return {
            status: body ? 200 : 404,
            headers: { "content-type": "text/html; charset=windows-1251" },
            body: encodeCp1251(body || "nf"),
            url: o.url,
            setCookies: [],
          };
        },
      }),
    log: () => undefined,
  });
  return { h, proxy, pageCalls, batches };
}

describe("artwork handler", () => {
  it("validates the items", async () => {
    const { h } = setup();
    expect((await h.artwork({} as never)).ok).toBe(false);
    const tooMany = Array.from({ length: 31 }, (_v, i) => ({ slug: "a" + i, title: "t" }));
    const r = await h.artwork({ items: tooMany });
    expect(!r.ok && r.code).toBe("bad_request");
    const bad = await h.artwork({ items: [{ slug: "../x", title: "t" }] });
    expect(!bad.ok && bad.code).toBe("bad_request");
  });

  it("answers art per slug, null for no match, without touching jut.su when originals are given", async () => {
    const { h, pageCalls } = setup();
    const r = await h.artwork({
      items: [
        {
          slug: "shingeki-no-kyojin",
          title: "Атака титанов",
          originalTitle: "Shingeki no Kyojin",
          years: [2013],
          episodes: 25,
        },
        { slug: "nothing-here", title: "Ничего", originalTitle: "Nothing Here" },
      ],
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data.art["shingeki-no-kyojin"]).toMatchObject({
      source: "anilist",
      banner: "https://s4.anilist.co/b.jpg",
    });
    expect(r.data.art["nothing-here"]).toBeNull();
    expect(pageCalls).toEqual([]);
  });

  it("reads the anime page for the original title and years when the app does not know them", async () => {
    const { h, pageCalls, batches } = setup({
      pages: { "/shingekii-no-kyojin/": fx("anime_shingekii.html") },
    });
    const r = await h.artwork({ items: [{ slug: "shingekii-no-kyojin", title: "Атака титанов" }] });
    expect(r.ok).toBe(true);
    expect(pageCalls).toEqual(["https://jut.su/shingekii-no-kyojin/"]);
    expect(batches[0][0]).toBe("shingekii no kyojin"); // the slug first, the page only after it failed
    expect(batches.length).toBeGreaterThan(1);
  });
});

describe("proxyUrl for images", () => {
  const stub = (h: ReturnType<typeof setup>["h"], url: string) => h.proxyUrl({ url });
  it("hands out a loopback /img URL for the artwork hosts and refuses others", async () => {
    const { h, proxy } = setup();
    const r = await stub(h, "https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/b1.jpg");
    expect(r.ok && r.data.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/img\?u=https%3A%2F%2Fs4\.anilist\.co%2F/);
    expect((await stub(h, "https://evil.example/x.jpg")).ok).toBe(false);
    await proxy.close();
  });
});

describe("isAllowedImage", () => {
  it("only https on the four hosts, no port or credentials", () => {
    [
      "https://s4.anilist.co/a.jpg",
      "https://img.anili.st/media/1",
      "https://media.kitsu.app/a.jpg",
      "https://media.kitsu.io/a.jpg",
    ].forEach((u) => expect(isAllowedImage(u)).toBe(true));
    [
      "http://s4.anilist.co/a.jpg",
      "https://s4.anilist.co:8443/a.jpg",
      "https://u@s4.anilist.co/a.jpg",
      "https://anilist.co/a.jpg",
      "https://s4.anilist.co.evil.com/a.jpg",
      "ftp://s4.anilist.co/a",
    ].forEach((u) => expect(isAllowedImage(u)).toBe(false));
  });
});

describe("StreamProxy /img route", () => {
  let upstream: http.Server | null = null;
  afterAll(() => upstream && upstream.close());
  const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);

  function get(
    url: string,
    method = "GET",
  ): Promise<{ status: number; headers: http.IncomingHttpHeaders; body: Buffer }> {
    return new Promise((resolve, reject) => {
      http
        .request(url, { method }, (res) => {
          const chunks: Buffer[] = [];
          res.on("data", (c) => chunks.push(c));
          res.on("end", () =>
            resolve({ status: res.statusCode || 0, headers: res.headers, body: Buffer.concat(chunks) }),
          );
        })
        .on("error", reject)
        .end();
    });
  }

  it("streams an image with its cache headers, refuses non-images, other methods and other hosts", async () => {
    upstream = http.createServer((req, res) => {
      if (req.url === "/a.png") {
        res.writeHead(200, {
          "Content-Type": "image/png",
          "Cache-Control": "max-age=31536000",
          ETag: '"x"',
          "Content-Length": String(PNG.length),
        });
        return res.end(PNG);
      }
      if (req.url === "/page") {
        res.writeHead(200, { "Content-Type": "text/html" });
        return res.end("<html>");
      }
      if (req.url === "/nocache.png") {
        res.writeHead(200, { "Content-Type": "image/png" });
        return res.end(PNG);
      }
      res.writeHead(404);
      res.end();
    });
    await new Promise<void>((r) => upstream!.listen(0, "127.0.0.1", () => r()));
    const base = "http://127.0.0.1:" + (upstream.address() as { port: number }).port;
    const proxy = new StreamProxy({ allowImage: (u) => u.indexOf(base) === 0 });
    const url = (path: string) => proxy.imageUrlFor(base + path);
    const ok = await get(await url("/a.png"));
    expect(ok.status).toBe(200);
    expect(ok.body.equals(PNG)).toBe(true);
    expect(ok.headers["content-type"]).toBe("image/png");
    expect(ok.headers["cache-control"]).toBe("max-age=31536000");
    expect(ok.headers["etag"]).toBe('"x"');
    expect((await get(await url("/nocache.png"))).headers["cache-control"]).toMatch(/max-age=\d+/);
    expect((await get(await url("/page"))).status).toBe(502);
    expect((await get(await url("/missing.png"))).status).toBe(404);
    expect((await get(await url("/a.png"), "POST")).status).toBe(405);
    const direct = (await url("/a.png")).replace(
      encodeURIComponent(base),
      encodeURIComponent("https://evil.example"),
    );
    expect((await get(direct)).status).toBe(403);
    await expect(proxy.imageUrlFor("https://evil.example/a.png")).rejects.toThrow();
    await proxy.close();
  });
});
