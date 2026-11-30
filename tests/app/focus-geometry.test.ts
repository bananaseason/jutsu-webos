import { describe, expect, it } from "vitest";
import { pickByAnchor, pickHorizontal, pickNearest, pickVertical } from "../../app/src/focus/geometry";
import type { Candidate, Rect } from "../../app/src/focus/geometry";
import { pageScrollTarget, rowScrollTarget, visibleWindow } from "../../app/src/focus/scroll";

const r = (left: number, top: number, w = 200, h = 300): Rect => ({
  left,
  top,
  right: left + w,
  bottom: top + h,
});
const cand = (id: string, left: number, top: number, w = 200, h = 300): Candidate => ({
  id,
  rect: r(left, top, w, h),
});

function line(prefix: string, top: number, n = 8, pitch = 216): Candidate[] {
  const out: Candidate[] = [];
  for (let i = 0; i < n; i++) out.push(cand(prefix + i, 96 + i * pitch, top));
  return out;
}

describe("pickByAnchor", () => {
  it("nearest by x, ties to the left", () => {
    const c = [cand("a", 0, 0, 100), cand("b", 200, 0, 100)]; // centres 50 and 250
    expect(pickByAnchor(c, 140)).toBe("a");
    expect(pickByAnchor(c, 160)).toBe("b");
    expect(pickByAnchor(c, 150)).toBe("a");
    expect(pickByAnchor([], 1)).toBeNull();
  });
});

describe("pickVertical", () => {
  const grid = [...line("r0-", 100), ...line("r1-", 500), ...line("r2-", 900)];
  const from = r(96 + 3 * 216, 100);

  it("moves to the nearest line below, nearest x to the anchor", () => {
    expect(pickVertical(from, grid, "down", 96 + 3 * 216 + 100)).toBe("r1-3");
    expect(pickVertical(from, grid, "down", 96 + 5 * 216 + 100)).toBe("r1-5");
  });

  it("never skips a line", () => {
    expect(pickVertical(r(96, 500), grid, "down", 196)).toBe("r2-0");
    expect(pickVertical(r(96, 500), grid, "up", 196)).toBe("r0-0");
  });

  it("returns null at the end", () => {
    expect(pickVertical(r(96, 900), grid, "down", 196)).toBeNull();
    expect(pickVertical(r(96, 100), grid, "up", 196)).toBeNull();
  });

  it("lines of slightly different tops count as one line", () => {
    const c = [cand("a", 0, 500), cand("b", 400, 505), cand("c", 800, 700)];
    expect(pickVertical(r(400, 100), c, "down", 500)).toBe("b");
  });
});

describe("pickVertical with tiles of different heights", () => {
  it("Down never goes sideways to a taller neighbour in the same row", () => {
    // a wide card (225 high) with a poster (300 high) beside it: the poster's centre is lower, but it is not below
    const wide = r(96, 100, 400, 225);
    const poster = cand("poster", 520, 100, 200, 300);
    const next = cand("next", 96, 500, 400, 225);
    expect(pickVertical(wide, [poster, next], "down", 296)).toBe("next");
    expect(pickVertical(wide, [poster], "down", 296)).toBeNull();
  });

  it("Up never goes sideways to a shorter neighbour in the same row", () => {
    const poster = r(520, 500, 200, 300);
    const wide = cand("wide", 96, 575, 400, 225); // bottom-aligned shorter tile, centre above the poster's
    const above = cand("above", 520, 100, 200, 300);
    expect(pickVertical(poster, [wide, above], "up", 620)).toBe("above");
    expect(pickVertical(poster, [wide], "up", 620)).toBeNull();
  });

  it("a tile starting exactly where the source ends is below it", () => {
    expect(pickVertical(r(96, 100), [cand("b", 96, 400)], "down", 196)).toBe("b");
  });
});

describe("pickHorizontal", () => {
  const row = line("x", 100, 4);
  it("steps to the neighbour on the same line", () => {
    expect(pickHorizontal(row[1].rect, row, "right")).toBe("x2");
    expect(pickHorizontal(row[1].rect, row, "left")).toBe("x0");
  });
  it("stays at the ends", () => {
    expect(pickHorizontal(row[3].rect, row, "right")).toBeNull();
    expect(pickHorizontal(row[0].rect, row, "left")).toBeNull();
  });
  it("ignores other lines unless fallback is on", () => {
    const other = [cand("below", 500, 800)];
    expect(pickHorizontal(r(0, 100), other, "right")).toBeNull();
    expect(pickHorizontal(r(0, 100), other, "right", true)).toBe("below");
  });
  it("prefers the vertically overlapping candidate", () => {
    const c = [cand("far-aligned", 600, 100), cand("near-off", 250, 800)];
    expect(pickHorizontal(r(0, 100), c, "right", true)).toBe("far-aligned");
  });
});

describe("pickNearest", () => {
  it("picks by centre distance", () => {
    expect(pickNearest(r(0, 0, 10, 10), [cand("a", 500, 0, 10, 10), cand("b", 100, 0, 10, 10)])).toBe("b");
  });
});

describe("rowScrollTarget", () => {
  const base = {
    elWidth: 200,
    viewW: 1920,
    padLeft: 96,
    padRight: 96,
    pitch: 216,
    contentW: 96 + 20 * 216 + 96,
  };
  it("does not scroll while the tile is inside the padded view", () => {
    expect(rowScrollTarget({ ...base, elLeft: 96 + 7 * 216, current: 0 })).toBe(0);
  });
  it("puts a hidden tile at the 2nd position", () => {
    // the 9th tile (index 8) is outside → x such that it sits at 96 + 216
    expect(rowScrollTarget({ ...base, elLeft: 96 + 8 * 216, current: 0 })).toBe(96 + 8 * 216 - (96 + 216));
  });
  it("scrolls back left and clamps at 0", () => {
    expect(rowScrollTarget({ ...base, elLeft: 96 + 1 * 216, current: 1000 })).toBe(0);
    expect(rowScrollTarget({ ...base, elLeft: 96 + 12 * 216, current: 1000 })).toBe(96 + 12 * 216 - 312);
  });
  it("clamps at the end of the content", () => {
    expect(rowScrollTarget({ ...base, elLeft: 96 + 19 * 216, current: 0 })).toBe(base.contentW - base.viewW);
  });
});

describe("pageScrollTarget", () => {
  const base = { viewH: 1080, inset: 54, contentH: 3000, current: 0 };
  it("nearest: untouched when visible, minimal otherwise", () => {
    expect(pageScrollTarget({ ...base, elTop: 100, elBottom: 400, mode: "nearest" })).toBe(0);
    expect(pageScrollTarget({ ...base, elTop: 900, elBottom: 1200, mode: "nearest" })).toBe(
      1200 - (1080 - 54),
    );
    expect(pageScrollTarget({ ...base, current: 500, elTop: 480, elBottom: 700, mode: "nearest" })).toBe(
      480 - 54,
    );
  });
  it("top: element top goes to the inset, clamped", () => {
    expect(pageScrollTarget({ ...base, elTop: 510, elBottom: 900, inset: 16, mode: "top" })).toBe(494);
    expect(pageScrollTarget({ ...base, elTop: 100, elBottom: 200, inset: 150, mode: "top" })).toBe(0);
    expect(pageScrollTarget({ ...base, elTop: 2990, elBottom: 3000, inset: 0, mode: "top" })).toBe(
      3000 - 1080,
    );
  });
});

describe("visibleWindow", () => {
  it("covers the view plus margins and always the focused item", () => {
    expect(
      visibleWindow({ total: 500, firstVisible: 100, visibleCount: 8, focused: 104, before: 6, after: 8 }),
    ).toEqual([94, 115]);
    expect(
      visibleWindow({ total: 500, firstVisible: 100, visibleCount: 8, focused: 300, before: 6, after: 8 }),
    ).toEqual([94, 308]);
    expect(
      visibleWindow({ total: 20, firstVisible: 0, visibleCount: 8, focused: -1, before: 6, after: 8 }),
    ).toEqual([0, 15]);
  });
});
