import "../setup";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { artCache } from "../../../app/src/art/cache";
import {
  BATCH,
  DEBOUNCE_MS,
  lookupArt,
  resetLoader,
  subscribeArt,
  wantArt,
} from "../../../app/src/art/loader";
import { setTransport } from "../../../app/src/platform/bridge";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let sent: Array<{ slugs: string[] }>;
let reply: (slugs: string[]) => unknown;

beforeEach(() => {
  localStorage.clear();
  artCache.reset();
  resetLoader();
  sent = [];
  reply = (slugs) => {
    const art: Record<string, unknown> = {};
    slugs.forEach(
      (s) =>
        (art[s] =
          s.indexOf("none") === 0
            ? null
            : { source: "anilist", cover: "https://s4.anilist.co/" + s + ".jpg" }),
    );
    return { ok: true, data: { art } };
  };
  setTransport((method, params) => {
    expect(method).toBe("artwork");
    const slugs = ((params.items as Array<{ slug: string }>) || []).map((i) => i.slug);
    sent.push({ slugs });
    return Promise.resolve(reply(slugs) as never);
  });
});
afterEach(() => {
  setTransport(null);
  resetLoader();
});

describe("art loader", () => {
  it("debounces, dedupes and sends batches of at most 30, one at a time", async () => {
    const heard: number[] = [];
    subscribeArt(() => heard.push(1));
    for (let i = 0; i < 70; i++) wantArt({ slug: "a" + i, title: "t" });
    wantArt({ slug: "a3", title: "t" });
    expect(sent.length).toBe(0); // never synchronous: the first paint is not blocked
    await sleep(DEBOUNCE_MS + 60);
    expect(sent.length).toBe(1);
    expect(sent[0].slugs.length).toBe(BATCH);
    await sleep(DEBOUNCE_MS * 3 + 100);
    expect(sent.map((s) => s.slugs.length)).toEqual([30, 30, 10]);
    expect(lookupArt("a69").state).toBe("hit");
    expect(heard.length).toBe(3);
  });

  it("does not ask again for cached hits and fresh nulls", async () => {
    wantArt({ slug: "a1", title: "t" });
    wantArt({ slug: "none1", title: "t" });
    await sleep(DEBOUNCE_MS + 60);
    expect(lookupArt("none1").state).toBe("none");
    wantArt({ slug: "a1", title: "t" });
    wantArt({ slug: "none1", title: "t" });
    await sleep(DEBOUNCE_MS + 60);
    expect(sent.length).toBe(1);
  });

  it("a «none» is asked once more when the anime page brings the original title", async () => {
    wantArt({ slug: "none1", title: "t" });
    await sleep(DEBOUNCE_MS + 60);
    wantArt({ slug: "none1", title: "t", originalTitle: "Original" });
    wantArt({ slug: "none1", title: "t", originalTitle: "Original" });
    await sleep(DEBOUNCE_MS + 60);
    expect(sent.length).toBe(2);
    wantArt({ slug: "none1", title: "t", originalTitle: "Original" });
    await sleep(DEBOUNCE_MS + 60);
    expect(sent.length).toBe(2);
  });

  it("priority goes first", async () => {
    wantArt({ slug: "low", title: "t" });
    wantArt({ slug: "hero", title: "t" }, true);
    await sleep(DEBOUNCE_MS + 60);
    expect(sent[0].slugs).toEqual(["hero", "low"]);
  });

  it("slugs the service left out, and failed calls, are not stored and not hammered", async () => {
    reply = () => ({ ok: true, data: { art: {} } });
    wantArt({ slug: "later", title: "t" });
    await sleep(DEBOUNCE_MS + 60);
    expect(lookupArt("later").state).toBe("unknown");
    wantArt({ slug: "later", title: "t" });
    await sleep(DEBOUNCE_MS + 60);
    expect(sent.length).toBe(1); // backed off for a minute
    reply = () => ({ ok: false, code: "network", message: "x" });
    wantArt({ slug: "err", title: "t" });
    await sleep(DEBOUNCE_MS + 60);
    expect(lookupArt("err").state).toBe("unknown");
    wantArt({ slug: "err", title: "t" });
    await sleep(DEBOUNCE_MS + 60);
    expect(sent.length).toBe(2);
  });
});
