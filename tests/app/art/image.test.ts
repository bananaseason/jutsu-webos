import "../setup";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { proxiable, resetImages, resolveImage, stats } from "../../../app/src/art/image";
import { setTransport } from "../../../app/src/platform/bridge";

const OriginalImage = globalThis.Image;
let loads: string[];
let okPrefixes: string[];
let proxyCalls: string[];
let proxyUrlFor: (u: string) => string;

class FakeImage {
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  set src(v: string) {
    loads.push(v);
    const ok = okPrefixes.some((p) => v.indexOf(p) === 0);
    setTimeout(() => (ok ? this.onload && this.onload() : this.onerror && this.onerror()), 0);
  }
}

beforeEach(() => {
  resetImages();
  loads = [];
  proxyCalls = [];
  okPrefixes = ["http://127.0.0.1:9999/img?u="];
  proxyUrlFor = (u) => "http://127.0.0.1:9999/img?u=" + encodeURIComponent(u);
  (globalThis as unknown as { Image: unknown }).Image = FakeImage;
  setTransport((method, params) => {
    expect(method).toBe("proxyUrl");
    proxyCalls.push(String(params.url));
    return Promise.resolve({ ok: true, data: { url: proxyUrlFor(String(params.url)) } } as never);
  });
});
afterEach(() => {
  (globalThis as unknown as { Image: unknown }).Image = OriginalImage;
  setTransport(null);
});

const A = "https://s4.anilist.co/a.jpg";
const B = "https://s4.anilist.co/b.jpg";

describe("resolveImage", () => {
  it("uses the direct URL when the TV loads it", async () => {
    okPrefixes = ["https://s4.anilist.co/"];
    expect(await resolveImage(A)).toBe(A);
    expect(proxyCalls).toEqual([]);
    expect(stats.direct).toBe(1);
  });

  it("an error on an AniList URL is retried once through the service proxy", async () => {
    const src = await resolveImage(A);
    expect(src).toBe("http://127.0.0.1:9999/img?u=" + encodeURIComponent(A));
    expect(loads).toEqual([A, src]);
    expect(proxyCalls).toEqual([A]);
  });

  it("remembers: the next image of that host goes through the proxy first, with no second service call", async () => {
    await resolveImage(A);
    loads = [];
    const src = await resolveImage(B);
    expect(src).toBe("http://127.0.0.1:9999/img?u=" + encodeURIComponent(B));
    expect(loads).toEqual([src]); // no failing direct load first
    expect(proxyCalls).toEqual([A]); // the base address was learned from the first answer
  });

  it("answers a repeated URL from memory and shares one load between concurrent asks", async () => {
    const [x, y] = await Promise.all([resolveImage(A), resolveImage(A)]);
    expect(x).toBe(y);
    expect(await resolveImage(A)).toBe(x);
    expect(loads.length).toBe(2);
  });

  it("gives up (null) when neither route loads, and does not retry that URL", async () => {
    okPrefixes = [];
    expect(await resolveImage(A)).toBeNull();
    const n = loads.length;
    expect(await resolveImage(A)).toBeNull();
    expect(loads.length).toBe(n);
  });

  it("a stale proxy address (service restarted on another port) is renewed once", async () => {
    await resolveImage(A);
    okPrefixes = ["http://127.0.0.1:7777/img?u="];
    proxyUrlFor = (u) => "http://127.0.0.1:7777/img?u=" + encodeURIComponent(u);
    const src = await resolveImage(B);
    expect(src).toBe("http://127.0.0.1:7777/img?u=" + encodeURIComponent(B));
    expect(proxyCalls).toEqual([A, B]);
  });

  it("never proxies other hosts or data: URLs", async () => {
    okPrefixes = [];
    expect(proxiable("https://gen.jut.su/x.jpg")).toBe(false);
    expect(proxiable("data:image/svg+xml,x")).toBe(false);
    expect(proxiable("https://media.kitsu.app/x.jpg")).toBe(true);
    expect(await resolveImage("https://gen.jut.su/x.jpg")).toBeNull();
    expect(proxyCalls).toEqual([]);
  });
});
