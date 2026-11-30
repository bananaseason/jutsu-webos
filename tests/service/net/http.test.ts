import * as http from "http";
import * as zlib from "zlib";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CookieJar } from "../../../service/src/net/cookies";
import { HttpError, fetchStream, request } from "../../../service/src/net/http";

let server: http.Server;
let base: string;
const seen: Array<{ url: string; cookie?: string; method?: string; body: string }> = [];

beforeAll(async () => {
  server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      seen.push({
        url: req.url || "",
        cookie: req.headers.cookie,
        method: req.method,
        body: Buffer.concat(chunks).toString(),
      });
      const u = req.url || "";
      if (u === "/start") {
        res.writeHead(302, { Location: "/mid", "Set-Cookie": ["a=1; Path=/"] });
        res.end();
      } else if (u === "/mid") {
        res.writeHead(301, { Location: "/end", "Set-Cookie": ["b=2; Path=/"] });
        res.end();
      } else if (u === "/end") {
        res.writeHead(200, { "Content-Type": "text/plain", "Set-Cookie": ["c=3; Path=/"] });
        res.end("done");
      } else if (u === "/loop") {
        res.writeHead(302, { Location: "/loop" });
        res.end();
      } else if (u === "/gzip") {
        res.writeHead(200, { "Content-Encoding": "gzip" });
        res.end(zlib.gzipSync("zipped body"));
      } else if (u === "/deflate") {
        res.writeHead(200, { "Content-Encoding": "deflate" });
        res.end(zlib.deflateSync("deflated body"));
      } else if (u === "/slow") {
        setTimeout(() => res.end("late"), 1500);
      } else if (u === "/stall-body") {
        res.writeHead(200, { "Content-Type": "video/mp4" });
        res.write("first");
        setTimeout(() => res.end("second"), 500);
      } else if (u === "/to-foreign") {
        res.writeHead(302, {
          Location: "http://localhost:" + (server.address() as { port: number }).port + "/end",
        });
        res.end();
      } else if (u === "/post-redirect") {
        res.writeHead(302, { Location: "/end" });
        res.end();
      } else {
        res.writeHead(200);
        res.end("ok " + (req.headers["accept-encoding"] || ""));
      }
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
  base = "http://127.0.0.1:" + (server.address() as { port: number }).port;
});
afterAll(() => new Promise<void>((r) => server.close(() => r())));

describe("request", () => {
  it("follows redirects and collects Set-Cookie on every hop", async () => {
    seen.length = 0;
    const jar = new CookieJar();
    const r = await request({ url: base + "/start", jar });
    expect(r.status).toBe(200);
    expect(r.body.toString()).toBe("done");
    expect(r.url).toBe(base + "/end");
    expect(r.setCookies).toEqual(["a=1; Path=/", "b=2; Path=/", "c=3; Path=/"]);
    // cookies set on hop 1 are sent on hop 2 and 3
    expect(seen.map((s) => s.cookie)).toEqual([undefined, "a=1", "a=1; b=2"]);
    expect(jar.header(base + "/")).toBe("a=1; b=2; c=3");
  });

  it("turns a POST into a GET after 302", async () => {
    seen.length = 0;
    await request({ method: "POST", url: base + "/post-redirect", body: "x=1" });
    expect(seen[0]).toMatchObject({ method: "POST", body: "x=1" });
    expect(seen[1]).toMatchObject({ method: "GET", body: "" });
  });

  it("gives up after maxRedirects", async () => {
    await expect(request({ url: base + "/loop", maxRedirects: 3 })).rejects.toMatchObject({
      code: "redirect",
    });
  });

  it("decodes gzip and deflate", async () => {
    expect((await request({ url: base + "/gzip" })).body.toString()).toBe("zipped body");
    expect((await request({ url: base + "/deflate" })).body.toString()).toBe("deflated body");
  });

  it("asks for gzip, deflate by default", async () => {
    expect((await request({ url: base + "/plain" })).body.toString()).toBe("ok gzip, deflate");
  });

  it("times out", async () => {
    const t0 = Date.now();
    const err = await request({ url: base + "/slow", timeoutMs: 200 }).catch((e) => e);
    expect(err).toBeInstanceOf(HttpError);
    expect(err.code).toBe("timeout");
    expect(err.retryable).toBe(true);
    expect(Date.now() - t0).toBeLessThan(1200);
  });

  it("reports connection errors as retryable network errors", async () => {
    const err = await request({ url: "http://127.0.0.1:1/", timeoutMs: 1000 }).catch((e) => e);
    expect(err).toMatchObject({ code: "network", retryable: true });
  });

  it("aborts through the handle", async () => {
    const handle = { abort: (_e?: Error) => undefined };
    const p = request({ url: base + "/slow", handle, timeoutMs: 5000 });
    setTimeout(() => handle.abort(), 50);
    await expect(p).rejects.toMatchObject({ code: "aborted" });
  });
});

describe("timeouts and allowUrl on streams", () => {
  it("the socket timeout covers the headers only: a body idle longer than timeoutMs is not aborted", async () => {
    const r = await fetchStream({ url: base + "/stall-body", timeoutMs: 150 });
    const chunks: Buffer[] = [];
    await new Promise<void>((resolve, reject) => {
      r.stream.on("data", (c: Buffer) => chunks.push(c));
      r.stream.on("end", () => resolve());
      r.stream.on("error", reject);
      r.stream.on("close", () => resolve());
    });
    expect(Buffer.concat(chunks).toString()).toBe("firstsecond");
  });

  it("request() still gives up on a body that stays idle past bodyIdleMs", async () => {
    const err = await request({ url: base + "/stall-body", timeoutMs: 5000, bodyIdleMs: 150 }).catch(
      (e) => e,
    );
    expect(err).toMatchObject({ code: "network", retryable: true });
  });

  it("allowUrl is asked for the first URL and for every redirect hop; the message has no URL", async () => {
    const allowed: string[] = [];
    const allowUrl = (u: string): boolean => {
      allowed.push(u);
      return u.indexOf("127.0.0.1") >= 0;
    };
    const err = await fetchStream({ url: base + "/to-foreign", allowUrl }).catch((e) => e);
    expect(err).toMatchObject({ code: "bad_url" });
    expect(allowed.length).toBe(2);
    expect(String(err.message)).toContain("localhost");
    expect(String(err.message)).not.toContain("/end");
    const ok = await fetchStream({ url: base + "/end", allowUrl });
    ok.stream.resume();
    expect(ok.status).toBe(200);
  });
});
