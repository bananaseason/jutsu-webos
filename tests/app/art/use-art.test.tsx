import "../setup";
import { render } from "preact";
import { act } from "preact/test-utils";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { artCache } from "../../../app/src/art/cache";
import { resetImages } from "../../../app/src/art/image";
import { resetLoader } from "../../../app/src/art/loader";
import { episodesOfInfo, queryOfAnime, queryOfCard } from "../../../app/src/art/use-art";
import { setTransport } from "../../../app/src/platform/bridge";
import { PosterCard } from "../../../app/src/ui/Cards";
import type { AnimeDetails } from "../../../shared/types";

const OriginalImage = globalThis.Image;
class FakeImage {
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  set src(_v: string) {
    setTimeout(() => this.onload && this.onload(), 0);
  }
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** preact flushes effects after paint (rAF / 100 ms): poll instead of guessing a delay */
async function until(cond: () => boolean, ms = 3000) {
  const t0 = Date.now();
  while (!cond() && Date.now() - t0 < ms) await act(async () => void (await sleep(20)));
}
let root: HTMLElement;
let calls: string[];

beforeEach(() => {
  localStorage.clear();
  artCache.reset();
  resetLoader();
  resetImages();
  calls = [];
  (globalThis as unknown as { Image: unknown }).Image = FakeImage;
  setTransport((method, params) => {
    calls.push(method);
    const items = params.items as Array<{ slug: string }>;
    return Promise.resolve({
      ok: true,
      data: {
        art: {
          [items[0].slug]: {
            source: "anilist",
            cover: "https://s4.anilist.co/c.jpg",
            banner: "https://s4.anilist.co/b.jpg",
            color: "#112233",
          },
        },
      },
    } as never);
  });
  document.body.innerHTML = '<div id="root"></div>';
  root = document.getElementById("root") as HTMLElement;
});
afterEach(() => {
  render(null, root);
  setTransport(null);
  resetLoader();
  (globalThis as unknown as { Image: unknown }).Image = OriginalImage;
});

const bgOf = () => (root.querySelector(".card-img") as HTMLElement).getAttribute("style") || "";

describe("PosterCard art", () => {
  it("shows the site thumbnail at once, then the AniList cover", async () => {
    await act(async () => {
      render(
        <PosterCard
          id="p1"
          title="T"
          poster="https://gen.jut.su/t.jpg"
          art={{ slug: "horimiya", title: "T" }}
        />,
        root,
      );
    });
    expect(bgOf()).toContain("gen.jut.su/t.jpg");
    await until(() => bgOf().indexOf("s4.anilist.co/c.jpg") >= 0);
    expect(bgOf()).toContain("s4.anilist.co/c.jpg");
    expect(calls).toEqual(["artwork"]);
  });

  it("a wide tile takes the banner", async () => {
    await act(async () => {
      render(
        <PosterCard
          id="p2"
          title="T"
          poster="https://gen.jut.su/t.jpg"
          wide
          art={{ slug: "bleach", title: "T" }}
        />,
        root,
      );
    });
    await until(() => bgOf().indexOf("s4.anilist.co/b.jpg") >= 0);
    expect(bgOf()).toContain("s4.anilist.co/b.jpg");
  });

  it("without `art` it is inert: no service call, the poster stays", async () => {
    await act(async () => {
      render(<PosterCard id="p3" title="T" poster="https://gen.jut.su/t.jpg" />, root);
    });
    await act(async () => {
      await sleep(600);
    });
    expect(calls).toEqual([]);
    expect(bgOf()).toContain("gen.jut.su/t.jpg");
  });

  it("a cached art shows without a service call", async () => {
    artCache.set("horimiya", { source: "anilist", cover: "https://s4.anilist.co/cached.jpg" });
    await act(async () => {
      render(
        <PosterCard
          id="p4"
          title="T"
          poster="https://gen.jut.su/t.jpg"
          art={{ slug: "horimiya", title: "T" }}
        />,
        root,
      );
    });
    await until(() => bgOf().indexOf("s4.anilist.co/cached.jpg") >= 0);
    expect(bgOf()).toContain("s4.anilist.co/cached.jpg");
    expect(calls).toEqual([]);
  });
});

describe("queries", () => {
  it("episodesOfInfo reads the site's «N серий»", () => {
    expect(episodesOfInfo("1 сезон, 1180 серий")).toBe(1180);
    expect(episodesOfInfo("3 сезона, 38 серий")).toBe(38);
    expect(episodesOfInfo("фильм")).toBeUndefined();
    expect(episodesOfInfo(undefined)).toBeUndefined();
  });
  it("queryOfCard / queryOfAnime carry title, years, episodes, original title", () => {
    expect(queryOfCard({ slug: "a", title: "Т", year: 2020, info: "2 сезона, 24 серии" })).toEqual({
      slug: "a",
      title: "Т",
      years: [2020],
      episodes: 24,
    });
    const d = {
      slug: "a",
      title: "Т",
      originalTitle: "Orig",
      years: "2013, 2017",
      seasons: [{ title: "1", episodes: [{ kind: "episode" }, { kind: "film" }, { kind: "episode" }] }],
    } as unknown as AnimeDetails;
    expect(queryOfAnime("a", d)).toEqual({
      slug: "a",
      title: "Т",
      originalTitle: "Orig",
      years: [2013, 2017],
      episodes: 2,
    });
  });
});
