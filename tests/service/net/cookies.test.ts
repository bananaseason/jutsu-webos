import { describe, expect, it } from "vitest";
import { CookieJar, parseSetCookie } from "../../../service/src/net/cookies";

const NOW = Date.UTC(2026, 10, 30, 12, 0, 0);
const jar = (c: ConstructorParameters<typeof CookieJar>[0] = []) => new CookieJar(c, () => NOW);

describe("parseSetCookie", () => {
  it("reads attributes", () => {
    const p = parseSetCookie(
      "dle_user_id=42; expires=Thu, 01-Jan-2037 00:00:00 GMT; Max-Age=60; path=/; Domain=.Jut.su; HttpOnly",
    );
    expect(p).toMatchObject({ name: "dle_user_id", value: "42", domain: "jut.su", path: "/", maxAge: 60 });
    expect(p!.expires).toBe(Date.UTC(2037, 0, 1) / 1000);
  });
  it("keeps '=' inside values and rejects nameless cookies", () => {
    expect(parseSetCookie("a=b=c")!.value).toBe("b=c");
    expect(parseSetCookie("=x")).toBeNull();
    expect(parseSetCookie("junk")).toBeNull();
  });
});

describe("CookieJar", () => {
  it("stores host-only cookies and sends them back to that host only", () => {
    const j = jar();
    j.store(["PHPSESSID=abc; path=/"], "https://jut.su/");
    expect(j.header("https://jut.su/anime/")).toBe("PHPSESSID=abc");
    expect(j.header("https://gen.jut.su/x")).toBe("");
  });

  it("Domain cookies match subdomains", () => {
    const j = jar();
    j.store(["a=1; Domain=jut.su"], "https://jut.su/");
    expect(j.header("https://gen.jut.su/x")).toBe("a=1");
    expect(j.header("https://notjut.su/")).toBe("");
  });

  it("ignores a Domain that does not cover the request host", () => {
    const j = jar();
    j.store(["a=1; Domain=evil.com"], "https://jut.su/");
    expect(j.toCookies()).toEqual([]);
  });

  it("matches paths on segment boundaries and orders longer paths first", () => {
    const j = jar();
    j.store(["a=1; path=/"], "https://jut.su/");
    j.store(["b=2; path=/anime"], "https://jut.su/");
    expect(j.header("https://jut.su/anime/x")).toBe("b=2; a=1");
    expect(j.header("https://jut.su/animex")).toBe("a=1");
  });

  it("default path comes from the request path", () => {
    const j = jar();
    j.store(["a=1"], "https://jut.su/engine/ajax/x.php");
    expect(j.toCookies()[0].path).toBe("/engine/ajax");
  });

  it("replaces by name+domain+path and deletes on Max-Age<=0 or past Expires", () => {
    const j = jar();
    j.store(["a=1"], "https://jut.su/");
    j.store(["a=2"], "https://jut.su/");
    expect(j.get("a")).toBe("2");
    j.store(["a=; Max-Age=0"], "https://jut.su/");
    expect(j.get("a")).toBeUndefined();
    j.store(["b=1"], "https://jut.su/");
    j.store(["b=x; expires=Thu, 01 Jan 1970 00:00:01 GMT"], "https://jut.su/");
    expect(j.get("b")).toBeUndefined();
  });

  it("Max-Age wins over Expires and sets an absolute expiry", () => {
    const j = jar();
    j.store(["a=1; Max-Age=100; expires=Thu, 01 Jan 1970 00:00:01 GMT"], "https://jut.su/");
    expect(j.toCookies()[0].expires).toBe(Math.floor(NOW / 1000) + 100);
  });

  it("drops expired cookies when loaded from a session", () => {
    const j = jar([
      { name: "old", value: "1", domain: ".jut.su", path: "/", expires: 5 },
      { name: "ok", value: "2", domain: ".jut.su", path: "/" },
    ]);
    expect(j.header("https://jut.su/")).toBe("ok=2");
  });

  it("round-trips through Session.cookies", () => {
    const a = jar();
    a.store(["dle_user_id=7; Domain=jut.su; Max-Age=1000", "s=1"], "https://jut.su/");
    const b = jar(a.toCookies());
    expect(b.header("https://jut.su/")).toBe(a.header("https://jut.su/"));
  });
});
