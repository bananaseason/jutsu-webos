import { describe, expect, it } from "vitest";
import { endThresholdS, resumePoint } from "../../../app/src/player/resume";

describe("endThresholdS", () => {
  it.each([
    // [duration, outro, expected]
    [1440, undefined, 1440 - 43.2],
    [1440, 1350, 1350],
    [1440, 1420, 1440 - 43.2], // outro later than the clamped rule: the first of both
    [300, undefined, 290], // 3 % = 9 -> clamped up to 10
    [6000, undefined, 5910], // 3 % = 180 -> clamped down to 90
    [undefined, 1350, 1350],
    [undefined, undefined, Infinity],
    [0, undefined, Infinity],
  ])("D=%s outro=%s -> %s", (d, o, expected) => {
    expect(endThresholdS(d, o)).toBeCloseTo(expected, 6);
  });
});

describe("resumePoint", () => {
  const ep = { durationS: 1440, outroStartS: 1350 };
  it.each([
    [undefined, 0],
    [0, 0],
    [10, 0],
    [30, 0], // 30 is not > 30
    [30.5, 25.5],
    [31, 26],
    [760, 755],
    [1349, 1344],
    [1350, 0], // at the end threshold
    [1439, 0],
  ])("resumeS=%s -> %s", (r, expected) => {
    expect(resumePoint({ ...ep, resumeS: r })).toBe(expected);
  });

  it("an episode with an end mark starts from 0", () => {
    expect(resumePoint({ ...ep, resumeS: 760 }, true)).toBe(0);
    expect(resumePoint({ ...ep, resumeS: 760 }, false)).toBe(755);
  });

  it("no duration and no outro: any position above 30 resumes", () => {
    expect(resumePoint({ resumeS: 900 })).toBe(895);
  });

  it("uses the clamped rule when there is no outro", () => {
    expect(resumePoint({ resumeS: 1396, durationS: 1440 })).toBe(1391);
    expect(resumePoint({ resumeS: 1397, durationS: 1440 })).toBe(0);
  });
});
