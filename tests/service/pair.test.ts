import * as http from "http";
import * as net from "net";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createHandlers } from "../../service/src/handlers";
import { esc, phonePage } from "../../service/src/pair-page";
import { CODE_TTL_MS, PairServer, pickLanAddress } from "../../service/src/pair";

interface Res {
  status: number;
  headers: http.IncomingHttpHeaders;
  body: string;
}

function request(port: number, method: string, path: string, body?: string, ctype?: string): Promise<Res> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: "127.0.0.1",
        port,
        method,
        path,
        headers: body === undefined ? {} : { "Content-Type": ctype || "application/x-www-form-urlencoded" },
      },
      (res) => {
        let text = "";
        res.setEncoding("utf8");
        res.on("data", (c: string) => (text += c));
        res.on("end", () => resolve({ status: res.statusCode || 0, headers: res.headers, body: text }));
      },
    );
    req.on("error", reject);
    if (body !== undefined) req.write(body);
    req.end();
  });
}

const form = (login: string, password: string) =>
  "login=" + encodeURIComponent(login) + "&password=" + encodeURIComponent(password);

const servers: PairServer[] = [];
function make(opts: ConstructorParameters<typeof PairServer>[0] = {}): PairServer {
  const s = new PairServer({ host: "127.0.0.1", preferredPort: 0, address: () => "192.168.1.50", ...opts });
  servers.push(s);
  return s;
}
afterEach(async () => {
  vi.useRealTimers();
  while (servers.length) await (servers.pop() as PairServer).close();
});

describe("pickLanAddress", () => {
  const a = (address: string, internal = false, family: string | number = "IPv4") => ({
    address,
    internal,
    family,
  });
  it("prefers wired over Wi-Fi over the rest, skips loopback, link-local and IPv6", () => {
    expect(
      pickLanAddress({
        lo: [a("127.0.0.1", true)],
        docker0: [a("172.17.0.1")],
        wlan0: [a("192.168.1.20")],
        eth0: [a("169.254.3.4"), a("fe80::1", false, "IPv6"), a("192.168.1.10")],
      }),
    ).toBe("192.168.1.10");
    expect(pickLanAddress({ wlan0: [a("192.168.1.20")], p2p0: [a("10.0.0.2")] })).toBe("192.168.1.20");
    expect(pickLanAddress({ en0: [a("10.1.1.5", false, 4)] })).toBe("10.1.1.5");
  });
  it("null without a LAN address", () => {
    expect(pickLanAddress({ lo: [a("127.0.0.1", true)], eth0: [a("169.254.1.1")] })).toBeNull();
  });
});

describe("code lifecycle", () => {
  it("start returns a url with an 8-char unambiguous code valid 5 minutes", async () => {
    const t = 1000;
    const s = make({ now: () => t });
    const info = await s.start();
    expect(info.code).toMatch(/^[ABCDEFGHJKMNPQRSTUVWXYZ2-9]{8}$/);
    expect(info.url).toBe("http://192.168.1.50:" + s.listeningPort() + "/p/" + info.code);
    expect(info.expiresAt).toBe(1000 + CODE_TTL_MS);
    expect((await s.start()).code).toBe(info.code); // reused
    expect((await s.start(true)).code).not.toBe(info.code); // renewed on demand
  });

  it("fails without a LAN address", async () => {
    const s = make({ address: () => null });
    await expect(s.start()).rejects.toThrow(/LAN/);
  });

  it("falls back to another port when the preferred one is busy", async () => {
    const blocker = net.createServer();
    await new Promise<void>((r) => blocker.listen(0, "127.0.0.1", () => r()));
    const busy = (blocker.address() as net.AddressInfo).port;
    const s = make({ preferredPort: busy });
    await s.start();
    expect(s.listeningPort()).not.toBe(busy);
    expect(s.listeningPort()).toBeGreaterThan(0);
    await new Promise<void>((r) => blocker.close(() => r()));
  });

  it("hands the credentials over, repeats them for 15 s, then wipes them", async () => {
    let t = 1000;
    const s = make({ now: () => t });
    const { code } = await s.start();
    expect(s.poll(code)).toEqual({ state: "waiting" });
    const port = s.listeningPort();
    const r = await request(port, "POST", "/p/" + code, form("naruto", "p@ss w+rd&ü"));
    expect(r.status).toBe(200);
    expect(s.poll(code)).toEqual({ state: "received", login: "naruto", password: "p@ss w+rd&ü" });
    t += 14_000; // the Luna reply was lost: the repeated pairPoll still gets them
    expect(s.poll(code)).toEqual({ state: "received", login: "naruto", password: "p@ss w+rd&ü" });
    t += 2_000;
    expect(s.poll(code)).toEqual({ state: "expired" });
    expect(JSON.stringify((s as unknown as { entries: unknown }).entries)).not.toContain("p@ss"); // nothing left in memory
  });

  it("pairResult wipes a taken code at once", async () => {
    const s = make();
    const { code } = await s.start();
    await request(s.listeningPort(), "POST", "/p/" + code, form("u", "secret-pw"));
    s.poll(code);
    s.result(code, true);
    expect(s.poll(code)).toEqual({ state: "expired" });
    expect(JSON.stringify((s as unknown as { entries: unknown }).entries)).not.toContain("secret-pw");
  });

  it("credentials of a submitted code never outlive 60 s, even when nobody polls", async () => {
    let t = 1000;
    const s = make({ now: () => t });
    const { code } = await s.start();
    await request(s.listeningPort(), "POST", "/p/" + code, form("u", "secret-pw"));
    const entries = (s as unknown as { entries: { [c: string]: { expiresAt: number } } }).entries;
    expect(entries[code].expiresAt).toBeLessThanOrEqual(t + 60_000);
    t += 61_000;
    expect(s.poll(code)).toEqual({ state: "expired" });
    expect(JSON.stringify(entries)).not.toContain("secret-pw");
  });

  it("stop wipes and drops a submitted code that was never picked up", async () => {
    const s = make();
    const { code } = await s.start();
    await request(s.listeningPort(), "POST", "/p/" + code, form("u", "secret-pw"));
    const entries = (s as unknown as { entries: unknown }).entries;
    s.stop();
    expect(JSON.stringify(entries)).not.toContain("secret-pw");
    expect(s.poll(code)).toEqual({ state: "expired" });
  });

  it("stop wipes a taken code's credentials", async () => {
    const s = make();
    const { code } = await s.start();
    await request(s.listeningPort(), "POST", "/p/" + code, form("u", "secret-pw"));
    s.poll(code);
    const entries = (s as unknown as { entries: unknown }).entries;
    s.stop();
    expect(JSON.stringify(entries)).not.toContain("secret-pw");
  });

  it("a code is single use: a second POST does not overwrite", async () => {
    const s = make();
    const { code } = await s.start();
    const port = s.listeningPort();
    await request(port, "POST", "/p/" + code, form("a", "1"));
    await request(port, "POST", "/p/" + code, form("evil", "2"));
    expect(s.poll(code)).toMatchObject({ state: "received", login: "a", password: "1" });
  });

  it("expires after the ttl: poll says expired, the phone gets the friendly page", async () => {
    let t = 0;
    const s = make({ now: () => t });
    const { code } = await s.start();
    const port = s.listeningPort();
    t = CODE_TTL_MS - 1;
    expect(s.poll(code).state).toBe("waiting");
    t = CODE_TTL_MS;
    expect(s.poll(code).state).toBe("expired");
    const r = await request(port, "GET", "/p/" + code);
    expect(r.status).toBe(404);
    expect(r.body).toContain("Код устарел");
    const st = await request(port, "GET", "/p/" + code + "/status");
    expect(JSON.parse(st.body).state).toBe("expired");
  });

  it("a renewed code takes over: a phone page on the old code still reaches the TV", async () => {
    const s = make();
    const first = (await s.start()).code;
    const second = (await s.start(true)).code;
    const port = s.listeningPort();
    await request(port, "POST", "/p/" + first, form("u", "p"));
    expect(s.poll(second)).toMatchObject({ state: "received", login: "u" });
    const st = await request(port, "GET", "/p/" + first + "/status");
    expect(JSON.parse(st.body).state).toBe("received");
  });

  it("result ok / failed drives the phone status; a failure opens a fresh code", async () => {
    const s = make();
    const { code } = await s.start();
    const port = s.listeningPort();
    const status = async (c: string) => JSON.parse((await request(port, "GET", "/p/" + c + "/status")).body);
    expect((await status(code)).state).toBe("waiting");
    await request(port, "POST", "/p/" + code, form("u", "bad"));
    expect((await status(code)).state).toBe("received");
    s.poll(code);
    expect((await status(code)).state).toBe("received");
    s.result(code, false, "Неверный логин или пароль — попробуйте ещё раз");
    const failed = await status(code);
    expect(failed.state).toBe("failed");
    expect(failed.message).toContain("Неверный");
    expect(failed.retry).toMatch(/^[A-Z0-9]{8}$/);
    expect(failed.retry).not.toBe(code);
    // the TV's next pairStart reuses that retry code, so the phone and the TV agree
    expect((await s.start()).code).toBe(failed.retry);
    await request(port, "POST", "/p/" + failed.retry, form("u", "good"));
    const got = s.poll(failed.retry);
    expect(got).toMatchObject({ state: "received", password: "good" });
    s.result(failed.retry, true);
    expect((await status(failed.retry)).state).toBe("ok");
  });

  it("stop kills unclaimed codes and closes the server; an attempt in flight keeps it for the phone", async () => {
    const s = make();
    const { code } = await s.start();
    s.stop();
    expect(s.poll(code).state).toBe("expired");
    expect(s.listeningPort()).toBe(0);

    const s2 = make();
    const c2 = (await s2.start()).code;
    const port = s2.listeningPort();
    await request(port, "POST", "/p/" + c2, form("u", "p"));
    s2.poll(c2);
    s2.result(c2, true);
    s2.stop(); // the TV left for Home; the phone still needs to read «ok»
    expect(s2.listeningPort()).toBe(port);
    const st = await request(port, "GET", "/p/" + c2 + "/status");
    expect(JSON.parse(st.body).state).toBe("ok");
  });

  it("closes itself 5 minutes after the last code expired", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    const s = make();
    await s.start();
    expect(s.listeningPort()).toBeGreaterThan(0);
    vi.advanceTimersByTime(CODE_TTL_MS + 1000);
    expect(s.listeningPort()).toBeGreaterThan(0); // expired, but the grace period runs
    vi.advanceTimersByTime(5 * 60 * 1000 + 1000);
    expect(s.listeningPort()).toBe(0);
  });
});

describe("HTTP", () => {
  it("GET serves a self-contained UTF-8 mobile page with autofill hints", async () => {
    const s = make();
    const { code } = await s.start();
    const r = await request(s.listeningPort(), "GET", "/p/" + code);
    expect(r.status).toBe(200);
    expect(r.headers["content-type"]).toBe("text/html; charset=utf-8");
    expect(r.headers["cache-control"]).toBe("no-store");
    expect(r.body).toContain('<meta charset="utf-8">');
    expect(r.body).toContain('autocomplete="username"');
    expect(r.body).toContain('autocomplete="current-password"');
    expect(r.body).toContain("Войти на телевизоре");
    expect(r.body).not.toMatch(/(src|href)="https?:/i); // no external resources
    expect(r.body).not.toContain("<link");
  });

  it("codes are case-insensitive in the url (typed by hand)", async () => {
    const s = make();
    const { code } = await s.start();
    const r = await request(s.listeningPort(), "GET", "/p/" + code.toLowerCase());
    expect(r.status).toBe(200);
  });

  it("POST parses UTF-8 form data and answers with the status page", async () => {
    const s = make();
    const { code } = await s.start();
    const r = await request(s.listeningPort(), "POST", "/p/" + code, form("дима", "пароль+1"));
    expect(r.status).toBe(200);
    expect(r.body).toContain("Телевизор входит…");
    expect(r.body).toContain("/status");
    expect(s.poll(code)).toMatchObject({ login: "дима", password: "пароль+1" });
  });

  it("POST rejects empty fields (400 + the form again) and bodies over 4 KB (413)", async () => {
    const s = make();
    const { code } = await s.start();
    const port = s.listeningPort();
    const empty = await request(port, "POST", "/p/" + code, form("", ""));
    expect(empty.status).toBe(400);
    expect(empty.body).toContain("Введите логин и пароль");
    const big = await request(port, "POST", "/p/" + code, form("u", "x".repeat(5000))).catch(
      (e: NodeJS.ErrnoException) => ({ status: e.code === "ECONNRESET" ? 413 : 0 }),
    );
    expect(big.status).toBe(413);
    expect(s.poll(code).state).toBe("waiting");
  });

  it("unknown routes are 404, wrong methods too", async () => {
    const s = make();
    await s.start();
    const port = s.listeningPort();
    expect((await request(port, "GET", "/")).status).toBe(404);
    expect((await request(port, "GET", "/p/")).status).toBe(404);
    expect((await request(port, "DELETE", "/p/ABCDEFGH")).status).toBe(404);
  });

  it("rate limit: 10 bad codes from one address → 429 for a minute", async () => {
    let t = 0;
    const s = make({ now: () => t });
    const { code } = await s.start();
    const port = s.listeningPort();
    for (let i = 0; i < 10; i++) expect((await request(port, "GET", "/p/BADCODE" + i)).status).toBe(404);
    expect((await request(port, "GET", "/p/" + code)).status).toBe(429); // even a good code is refused
    t = 59 * 1000;
    expect((await request(port, "GET", "/p/" + code)).status).toBe(429);
    t = 61 * 1000;
    expect((await request(port, "GET", "/p/" + code)).status).toBe(200);
  });

  it("never logs the credentials or the code", async () => {
    const lines: string[] = [];
    const spy = vi
      .spyOn(console, "log")
      .mockImplementation((...a: unknown[]) => void lines.push(a.join(" ")));
    const s = make();
    const { code } = await s.start();
    await request(s.listeningPort(), "POST", "/p/" + code, form("secretlogin", "secretpass"));
    s.poll(code);
    s.result(code, false, "x");
    spy.mockRestore();
    expect(lines.join("\n")).not.toMatch(/secretlogin|secretpass/);
    expect(lines.join("\n")).not.toContain(code);
  });
});

describe("HTML escaping", () => {
  it("esc covers the five dangerous characters", () => {
    expect(esc(`<a href="x">&'</a>`)).toBe("&lt;a href=&quot;x&quot;&gt;&amp;&#39;&lt;/a&gt;");
  });
  it("an error message is escaped in the page and the code cannot break the script", () => {
    const html = phonePage("ABC</script><b>", "form", '<img src=x onerror="alert(1)">');
    expect(html).not.toContain("<img src=x");
    expect(html).toContain("&lt;img src=x onerror=&quot;alert(1)&quot;&gt;");
    expect(html).not.toContain("</script><b>");
    expect(html).toContain("\\u003c/script>");
  });
});

describe("service methods", () => {
  it("pairStart / pairPoll / pairResult / pairStop through the handler table", async () => {
    const s = make();
    const h = createHandlers({ pair: s, log: () => undefined });
    const start = await h.pairStart({});
    expect(start.ok).toBe(true);
    if (!start.ok) return;
    const code = start.data.code;
    await request(s.listeningPort(), "POST", "/p/" + code, form("u", "p"));
    const poll = await h.pairPoll({ code });
    expect(poll).toEqual({ ok: true, data: { state: "received", login: "u", password: "p" } });
    expect(await h.pairResult({ code, ok: true })).toEqual({ ok: true, data: {} });
    expect(await h.pairStop({})).toEqual({ ok: true, data: {} });
    const bad = await h.pairPoll({} as never).catch((e: { code?: string }) => e);
    expect(bad).toMatchObject({ code: "bad_request" });
  });

  it("pairStart without a LAN address is a network error", async () => {
    const h = createHandlers({ pair: make({ address: () => null }), log: () => undefined });
    expect(await h.pairStart({})).toMatchObject({ ok: false, code: "network" });
  });
});
