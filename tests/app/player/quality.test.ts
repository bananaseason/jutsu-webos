import { describe, expect, it } from "vitest";
import { nextLower, pickSource } from "../../../app/src/player/quality";

const mk = (...q: number[]) => q.map((quality) => ({ quality, url: "u" + quality }));
const q = (s: { quality: number } | undefined) => (s ? s.quality : null);

describe("pickSource", () => {
  it.each([
    [[1080, 720, 480, 360], "auto", 1080],
    [[720, 480, 360], "auto", 720],
    [[360, 720], "auto", 720],
    [[1080], "auto", 1080],
    [[1080, 720, 480, 360], 720, 720],
    [[1080, 480, 360], 720, 480], // the next lower
    [[1080, 720], 360, 720], // nothing that low: the lowest available
    [[1080, 720, 480, 360], 1080, 1080],
    [[720, 480], 1080, 720],
    [[480], 360, 480],
  ] as Array<[number[], "auto" | number, number]>)("%j %s -> %s", (have, pref, want) => {
    expect(q(pickSource(mk(...have), pref))).toBe(want);
  });

  it("is independent of the order of the sources and returns the source itself", () => {
    const s = mk(360, 1080, 720);
    expect(pickSource(s, "auto")).toBe(s[1]);
    expect(pickSource(s, 720)).toBe(s[2]);
  });

  it("returns undefined when nothing is offered", () => {
    expect(pickSource([], "auto")).toBeUndefined();
    expect(pickSource([], 720)).toBeUndefined();
  });

  it("does not mutate its input", () => {
    const s = mk(360, 1080, 720);
    pickSource(s, "auto");
    expect(s.map((x) => x.quality)).toEqual([360, 1080, 720]);
  });
});

describe("nextLower", () => {
  it.each([
    [[1080, 720, 480, 360], 1080, 720],
    [[1080, 720, 480, 360], 720, 480],
    [[1080, 480], 1080, 480],
    [[1080, 720], 720, null],
    [[720], 720, null],
    [[1080, 720], 1000, 720], // a current quality that is not offered
  ] as Array<[number[], number, number | null]>)("%j from %s -> %s", (have, cur, want) => {
    expect(q(nextLower(mk(...have), cur))).toBe(want);
  });

  it("empty -> undefined", () => {
    expect(nextLower([], 1080)).toBeUndefined();
  });
});
