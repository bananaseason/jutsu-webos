import * as http from "http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { StreamProxy, isAllowedUpstream, upstreamCandidates } from "../../../service/src/net/proxy";

const DATA = Buffer.alloc(1000);
for (let i = 0; i < DATA.length; i++) DATA[i] = i % 251;

let upstream: http.Server;
let upBase: string;
const seen: Array<{ method?: string; ua?: string; range?: string; referer?: string; url?: string }> = [];
let aborted = 0;
let proxy: StreamProxy;

beforeAll(async () => {
  upstream = http.createServer((req, res) => {
    seen.push({
      method: req.method,
      ua: req.headers["user-agent"],
      range: req.headers.range,
      referer: req.headers.referer,
      url: req.url,
    });
    if (req.url === "/redir") {
      res.writeHead(302, { Location: "/video.mp4" });
      return res.end();
    }
    if (req.url === "/redir-out") {
      res.writeHead(302, {
        Location: "http://localhost:" + (upstream.address() as { port: number }).port + "/video.mp4",
      });
      return res.end();
    }
    if (req.url === "/pause") {
      res.writeHead(200, { "Content-Type": "video/mp4" });
      res.write("head");
      setTimeout(() => res.end("tail"), 600);
      return;
    }
    if (req.url === "/forbidden") {
      res.writeHead(403);
      return res.end("no");
    }
    if (req.url === "/endless") {
      res.writeHead(200, { "Content-Type": "video/mp4" });
      const iv = setInterval(() => res.write(Buffer.alloc(1024)), 10);
      req.on("close", () => {
        clearInterval(iv);
        aborted++;
      });
      res.on("close", () => clearInterval(iv));
      return;
    }
    const m = /bytes=(\d+)-(\d*)/.exec(req.headers.range || "");
    if (m) {
      const a = parseInt(m[1], 10);
      const b = m[2] ? parseInt(m[2], 10) : DATA.length - 1;
      res.writeHead(206, {
        "Content-Type": "video/mp4",
        "Content-Length": String(b - a + 1),
        "Content-Range": `bytes ${a}-${b}/${DATA.length}`,
        "Accept-Ranges": "bytes",
      });
      return res.end(req.method === "HEAD" ? undefined : DATA.slice(a, b + 1));
    }
    res.writeHead(200, {
      "Content-Type": "video/mp4",
      "Content-Length": String(DATA.length),
      "Accept-Ranges": "bytes",
    });
    res.end(req.method === "HEAD" ? undefined : DATA);
  });
  await new Promise<void>((r) => upstream.listen(0, "127.0.0.1", () => r()));
  upBase = "http://127.0.0.1:" + (upstream.address() as { port: number }).port;
  proxy = new StreamProxy({ allowUrl: () => true });
});
afterAll(async () => {
  await proxy.close();
  await new Promise<void>((r) => upstream.close(() => r()));
});

function get(
  url: string,
  opts: http.RequestOptions = {},
): Promise<{ status: number; headers: http.IncomingHttpHeaders; body: Buffer }> {
  return new Promise((resolve, reject) => {
    http
      .request(url, opts, (res) => {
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

describe("StreamProxy", () => {
  it("streams the upstream with the registered UA and Referer", async () => {
    seen.length = 0;
    const url = await proxy.urlFor(upBase + "/video.mp4", "TestUA/1.0");
    expect(url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/v\/[0-9a-f]+$/);
    const r = await get(url);
    expect(r.status).toBe(200);
    expect(r.body.equals(DATA)).toBe(true);
    expect(r.headers["content-length"]).toBe("1000");
    expect(seen[0]).toMatchObject({ ua: "TestUA/1.0", referer: "https://jut.su/" });
  });

  it("passes Range through: 206, Content-Range, Accept-Ranges", async () => {
    seen.length = 0;
    const url = await proxy.urlFor(upBase + "/video.mp4", "UA");
    const r = await get(url, { headers: { Range: "bytes=100-199" } });
    expect(r.status).toBe(206);
    expect(r.headers["content-range"]).toBe("bytes 100-199/1000");
    expect(r.headers["accept-ranges"]).toBe("bytes");
    expect(r.headers["content-type"]).toBe("video/mp4");
    expect(r.body.equals(DATA.slice(100, 200))).toBe(true);
    expect(seen[0].range).toBe("bytes=100-199");
  });

  it("serves open-ended ranges", async () => {
    const url = await proxy.urlFor(upBase + "/video.mp4", "UA");
    const r = await get(url, { headers: { Range: "bytes=900-" } });
    expect(r.status).toBe(206);
    expect(r.body.length).toBe(100);
  });

  it("answers HEAD with headers only", async () => {
    const url = await proxy.urlFor(upBase + "/video.mp4", "UA");
    const r = await get(url, { method: "HEAD" });
    expect(r.status).toBe(200);
    expect(r.headers["content-length"]).toBe("1000");
    expect(r.body.length).toBe(0);
  });

  it("follows upstream redirects", async () => {
    const url = await proxy.urlFor(upBase + "/redir", "UA");
    expect((await get(url)).body.equals(DATA)).toBe(true);
  });

  it("passes an upstream refusal through", async () => {
    const url = await proxy.urlFor(upBase + "/forbidden", "UA");
    expect((await get(url)).status).toBe(403);
  });

  it("404 for unknown tokens and other paths; 405 for POST", async () => {
    const url = await proxy.urlFor(upBase + "/video.mp4", "UA");
    const origin = url.slice(0, url.indexOf("/v/"));
    expect((await get(origin + "/v/nope")).status).toBe(404);
    expect((await get(origin + "/other")).status).toBe(404);
    expect((await get(url, { method: "POST" })).status).toBe(405);
  });

  it("aborts the upstream when the client disconnects", async () => {
    const before = aborted;
    const url = await proxy.urlFor(upBase + "/endless", "UA");
    await new Promise<void>((resolve) => {
      const req = http.get(url, (res) => {
        res.once("data", () => {
          req.destroy();
          resolve();
        });
      });
      req.on("error", () => undefined);
    });
    for (let i = 0; i < 50 && aborted === before; i++) await new Promise((r) => setTimeout(r, 40));
    expect(aborted).toBe(before + 1);
  });

  it("an upstream body that idles longer than timeoutMs is not aborted (paused <video>)", async () => {
    const p = new StreamProxy({ timeoutMs: 150, allowUrl: () => true });
    try {
      const r = await get(await p.urlFor(upBase + "/pause", "UA"));
      expect(r.status).toBe(200);
      expect(r.body.toString()).toBe("headtail");
    } finally {
      await p.close();
    }
  });

  it("re-checks the host on every redirect hop: a hop to a foreign host is a 502", async () => {
    const p = new StreamProxy({ allowUrl: (u) => u.indexOf("127.0.0.1") >= 0 });
    try {
      expect((await get(await p.urlFor(upBase + "/redir-out", "UA"))).status).toBe(502);
      expect((await get(await p.urlFor(upBase + "/redir", "UA"))).status).toBe(200);
    } finally {
      await p.close();
    }
  });

  it("tokens expire", async () => {
    let t = 1000;
    const p = new StreamProxy({ ttlMs: 6 * 3600 * 1000, now: () => t, allowUrl: () => true });
    try {
      const url = await p.urlFor(upBase + "/video.mp4", "UA");
      expect((await get(url)).status).toBe(200);
      t += 6 * 3600 * 1000 + 1;
      expect((await get(url)).status).toBe(404);
    } finally {
      await p.close();
    }
  });
});

describe("isAllowedUpstream / default proxy", () => {
  it("only yandexwebcache.org and jut.su over http(s) on the default port", () => {
    expect(isAllowedUpstream("https://r1.yandexwebcache.org/a.mp4?derou=1")).toBe(true);
    expect(isAllowedUpstream("http://jut.su/a")).toBe(true);
    expect(isAllowedUpstream("https://v.jut.su/a")).toBe(true);
    expect(isAllowedUpstream("http://127.0.0.1/a")).toBe(false);
    expect(isAllowedUpstream("https://jut.su.evil.com/a")).toBe(false);
    expect(isAllowedUpstream("https://notjut.su/a")).toBe(false);
    expect(isAllowedUpstream("https://jut.su:8443/a")).toBe(false);
    expect(isAllowedUpstream("https://u:p@jut.su/a")).toBe(false);
    expect(isAllowedUpstream("file:///etc/passwd")).toBe(false);
  });

  it("the default proxy refuses to register a foreign upstream", async () => {
    const p = new StreamProxy();
    await expect(p.urlFor(upBase + "/video.mp4", "UA")).rejects.toThrow(/not allowed/);
    await p.close();
  });
});

describe("upstreamCandidates", () => {
  it("prefers http for yandexwebcache, https second", () => {
    expect(upstreamCandidates("https://r240104.yandexwebcache.org/a/b.mp4?x=1")).toEqual([
      "http://r240104.yandexwebcache.org/a/b.mp4?x=1",
      "https://r240104.yandexwebcache.org/a/b.mp4?x=1",
    ]);
    expect(upstreamCandidates("https://example.com/a")).toEqual(["https://example.com/a"]);
  });

  it("falls back to https when the http form fails", async () => {
    const calls: string[] = [];
    const p = new StreamProxy({
      allowUrl: () => true,
      fetch: ((o: { url: string }) => {
        calls.push(o.url);
        return o.url.indexOf("http:") === 0
          ? Promise.reject(new Error("refused"))
          : import("../../../service/src/net/http").then((m) =>
              m.fetchStream({ url: upBase + "/video.mp4" }),
            );
      }) as never,
    });
    try {
      const url = await p.urlFor("https://r1.yandexwebcache.org/v.mp4", "UA");
      const r = await get(url);
      expect(r.status).toBe(200);
      expect(calls).toEqual(["http://r1.yandexwebcache.org/v.mp4", "https://r1.yandexwebcache.org/v.mp4"]);
    } finally {
      await p.close();
    }
  });
});
