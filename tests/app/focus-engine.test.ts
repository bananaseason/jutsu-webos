import { beforeEach, describe, expect, it, vi } from "vitest";
import { FocusEngine } from "../../app/src/focus/engine";
import type { NodeSpec } from "../../app/src/focus/engine";
import type { Rect } from "../../app/src/focus/geometry";

let engine: FocusEngine;
let order = 0;

function add(id: string, zone: string, rect: Rect, extra: Partial<NodeSpec> = {}): () => void {
  const el = document.createElement("div");
  el.setAttribute("data-order", String(order++));
  document.body.appendChild(el);
  return engine.registerNode({ id, zone, el, getRect: () => rect, ...extra });
}

const rc = (left: number, top: number, w = 200, h = 300): Rect => ({
  left,
  top,
  right: left + w,
  bottom: top + h,
});

/** a row of n tiles at `top`, ids `${zone}${i}`, returns unregister fns */
function addRow(zone: string, top: number, n: number, extra: (i: number) => Partial<NodeSpec> = () => ({})) {
  const off: Array<() => void> = [];
  for (let i = 0; i < n; i++) off.push(add(zone + i, zone, rc(96 + i * 216, top), extra(i)));
  return off;
}

beforeEach(() => {
  document.body.innerHTML = "";
  order = 0;
  engine = new FocusEngine();
  engine.syncSettle = true;
});

describe("rows", () => {
  beforeEach(() => {
    engine.registerZone({ id: "A", kind: "row", group: "rows" });
    addRow("A", 100, 5);
  });

  it("starts on the first node and moves right/left without wrapping", () => {
    expect(engine.current).toBe("A0");
    engine.handleKey("right");
    engine.handleKey("right");
    expect(engine.current).toBe("A2");
    for (let i = 0; i < 10; i++) engine.handleKey("right");
    expect(engine.current).toBe("A4");
    for (let i = 0; i < 10; i++) engine.handleKey("left");
    expect(engine.current).toBe("A0");
  });

  it("reports a bounce at an end", () => {
    const fn = vi.fn();
    engine.onBounce(fn);
    engine.handleKey("left");
    expect(fn).toHaveBeenCalledWith("A", "left");
  });

  it("marks the focused element with data-focus and fires callbacks", () => {
    const onFocus = vi.fn();
    const onBlur = vi.fn();
    add("X", "A", rc(96 + 5 * 216, 100), { onFocus, onBlur });
    engine.focus("X");
    expect(onFocus).toHaveBeenCalledTimes(1);
    expect(document.querySelectorAll("[data-focus]").length).toBe(1);
    engine.focus("A0");
    expect(onBlur).toHaveBeenCalledTimes(1);
    expect(document.querySelectorAll("[data-focus]").length).toBe(1);
  });

  it("Enter activates; held Enter does not repeat", () => {
    const onEnter = vi.fn();
    engine.updateNode("A0", { onEnter });
    engine.handleKey("enter");
    engine.handleKey("enter", true);
    expect(onEnter).toHaveBeenCalledTimes(1);
  });

  it("node onKey can consume a direction", () => {
    engine.updateNode("A0", { onKey: (k) => k === "right" });
    engine.handleKey("right");
    expect(engine.current).toBe("A0");
  });
});

describe("vertical moves", () => {
  beforeEach(() => {
    engine.registerZone({ id: "A", kind: "row", group: "rows" });
    engine.registerZone({ id: "B", kind: "row", group: "rows" });
    engine.registerZone({ id: "C", kind: "row", group: "rows" });
    addRow("A", 100, 8);
    addRow("B", 500, 3);
    addRow("C", 900, 8);
  });

  it("peer rows use the anchor x; Up then Down returns to the same tile", () => {
    engine.focus("A6");
    engine.handleKey("down");
    expect(engine.current).toBe("B2"); // B has only 3 tiles: nearest to x of A6
    engine.handleKey("down");
    expect(engine.current).toBe("C6"); // the anchor stayed at A6's x
    engine.handleKey("up");
    engine.handleKey("up");
    expect(engine.current).toBe("A6");
  });

  it("Left/Right resets the anchor", () => {
    engine.focus("A6");
    engine.handleKey("down"); // B2
    engine.handleKey("left"); // B1
    engine.handleKey("down");
    expect(engine.current).toBe("C1");
  });

  it("nothing below: stays and bounces", () => {
    engine.focus("C0");
    const fn = vi.fn();
    engine.onBounce(fn);
    engine.handleKey("down");
    expect(engine.current).toBe("C0");
    expect(fn).toHaveBeenCalledWith("C", "down");
  });
});

describe("row memory", () => {
  function setup(memory: boolean) {
    engine.registerZone({ id: "top", kind: "row", leave: ["down"] });
    engine.registerZone({ id: "R", kind: "row", group: "rows", memory });
    add("t0", "top", rc(96, 10, 150, 80));
    add("t1", "top", rc(300, 10, 150, 80));
    addRow("R", 200, 8);
  }

  it("restores the last tile when entering from a non-peer zone", () => {
    setup(true);
    engine.focus("R5");
    engine.handleKey("up");
    expect(engine.current).toBe("t0"); // the zone's memory (initial focus), not the nearest chip
    engine.focus("t1");
    engine.focus("R5");
    engine.handleKey("up");
    expect(engine.current).toBe("t1"); // remembered
    engine.handleKey("left"); // resets the anchor
    engine.handleKey("down");
    expect(engine.current).toBe("R5"); // memory, not the tile nearest by x
  });

  it("can be disabled per zone: then nearest by x", () => {
    setup(false);
    engine.focus("R5");
    engine.handleKey("up");
    engine.handleKey("left");
    engine.handleKey("down");
    expect(engine.current).toBe("R0");
  });
});

describe("zone edges and leave rules", () => {
  it("leave: [] keeps focus inside (keyboard of a dialog)", () => {
    engine.registerZone({ id: "A", kind: "row", leave: "none" });
    engine.registerZone({ id: "B", kind: "row" });
    addRow("A", 100, 2);
    addRow("B", 500, 2);
    engine.focus("A0");
    engine.handleKey("down");
    expect(engine.current).toBe("A0");
  });

  it("leaves a free zone sideways to a neighbouring zone", () => {
    engine.registerZone({ id: "kbd", kind: "free", leave: "all" });
    engine.registerZone({ id: "res", kind: "grid" });
    add("k0", "kbd", rc(0, 100, 72, 80));
    add("k1", "kbd", rc(80, 100, 72, 80));
    add("g0", "res", rc(400, 90, 200, 300));
    engine.focus("k1");
    engine.handleKey("right");
    expect(engine.current).toBe("g0");
  });

  it("onEdge target wins over geometry", () => {
    engine.registerZone({
      id: "kbd",
      kind: "free",
      leave: "all",
      onEdge: (d) => (d === "left" ? "field" : undefined),
    });
    add("field", "form", rc(0, 0, 100, 50));
    add("k0", "kbd", rc(500, 300, 72, 80));
    engine.focus("k0");
    engine.handleKey("left");
    expect(engine.current).toBe("field");
  });

  it("explicit node nav ({zone}) wins and uses zone memory", () => {
    engine.registerZone({ id: "kbd", kind: "free" });
    add("f", "form", rc(0, 0, 100, 50), { nav: { right: { zone: "kbd" } } });
    add("k0", "kbd", rc(500, 0, 72, 80));
    add("k1", "kbd", rc(600, 0, 72, 80));
    engine.focus("k1");
    engine.focus("f");
    engine.handleKey("right");
    expect(engine.current).toBe("k1");
  });
});

describe("focus traps (dialogs)", () => {
  it("only the trap's nodes are reachable; focus returns on close", () => {
    engine.registerZone({ id: "A", kind: "row", scope: "root" });
    addRow("A", 100, 3);
    engine.focus("A1");
    const offScope = engine.registerScope({ id: "dlg", trap: true });
    engine.registerZone({ id: "D", kind: "row", scope: "dlg", leave: "none" });
    add("yes", "D", rc(300, 400, 150, 80), { autoFocus: true });
    add("no", "D", rc(500, 400, 150, 80));
    expect(engine.current).toBe("yes");
    expect(engine.focus("A0")).toBe(false); // behind the trap
    engine.handleKey("up");
    expect(engine.current).toBe("yes");
    engine.handleKey("right");
    expect(engine.current).toBe("no");
    offScope();
    expect(engine.current).toBe("A1"); // closing the trap gives the focus back
  });

  it("restores the previous focus when the trap unmounts with its nodes", () => {
    engine.registerZone({ id: "A", kind: "row" });
    addRow("A", 100, 3);
    engine.focus("A2");
    const offScope = engine.registerScope({ id: "dlg", trap: true });
    engine.registerZone({ id: "D", kind: "row", scope: "dlg" });
    const offYes = add("yes", "D", rc(300, 400, 150, 80), { autoFocus: true });
    expect(engine.current).toBe("yes");
    offYes();
    offScope();
    expect(engine.current).toBe("A2");
  });
});

describe("focus is never lost", () => {
  it("removed focused item: same index, else previous", () => {
    engine.registerZone({ id: "A", kind: "row" });
    const off = addRow("A", 100, 5);
    engine.focus("A2");
    off[2]();
    expect(engine.current).toBe("A3"); // same index now holds the next tile
    engine.focus("A4");
    off[4]();
    expect(engine.current).toBe("A3"); // was last: previous
  });

  it("whole list replaced (filter change): same index of the new list", () => {
    engine.registerZone({ id: "G", kind: "grid" });
    const old = addRow("G", 100, 4);
    engine.focus("G2");
    engine.syncSettle = false; // a real refresh: the list is replaced within one commit, settling runs after it
    vi.useFakeTimers();
    old.forEach((f) => f());
    expect(engine.current).toBeNull();
    for (let i = 0; i < 4; i++) add("N" + i, "G", rc(96 + i * 216, 100));
    vi.runAllTimers();
    vi.useRealTimers();
    expect(engine.current).toBe("N2");
  });

  it("falls to the first node of another zone when its zone is empty", () => {
    engine.registerZone({ id: "A", kind: "row" });
    engine.registerZone({ id: "B", kind: "row" });
    const a = addRow("A", 100, 1);
    addRow("B", 500, 2);
    engine.focus("A0");
    a[0]();
    expect(engine.current).toBe("B0");
  });
});

describe("initial focus and async lists", () => {
  it("autoFocus node wins over the first node", () => {
    engine.registerZone({ id: "A", kind: "row" });
    addRow("A", 100, 3, (i) => ({ autoFocus: i === 1 }));
    expect(engine.current).toBe("A1");
  });

  it("a late autoFocus node takes focus only until the user touched something", () => {
    engine.registerZone({ id: "A", kind: "row" });
    addRow("A", 100, 2);
    expect(engine.current).toBe("A0");
    add("hero", "A", rc(96 + 3 * 216, 100), { autoFocus: true });
    expect(engine.current).toBe("hero");

    // a second screen: user moves, then an async list arrives
    engine.handleKey("left");
    expect(engine.current).toBe("A1");
    add("late", "A", rc(96 + 4 * 216, 100), { autoFocus: true });
    expect(engine.current).toBe("A1");
  });

  it("resetTouched lets the next screen's autoFocus apply", () => {
    engine.registerZone({ id: "A", kind: "row" });
    addRow("A", 100, 2);
    engine.handleKey("right");
    engine.resetTouched();
    add("auto", "A", rc(96 + 3 * 216, 100), { autoFocus: true });
    expect(engine.current).toBe("auto");
  });

  it("does not steal focus when items arrive while the user is on another element", () => {
    engine.registerZone({ id: "A", kind: "row" });
    engine.registerZone({ id: "B", kind: "row" });
    addRow("A", 100, 2);
    engine.handleKey("right");
    addRow("B", 500, 3);
    expect(engine.current).toBe("A1");
  });
});

describe("snapshot / restore", () => {
  it("re-applies focus and zone memory after the screen was rebuilt", () => {
    engine.registerZone({ id: "A", kind: "row", group: "rows" });
    engine.registerZone({ id: "B", kind: "row", group: "rows" });
    const a = addRow("A", 100, 5);
    const b = addRow("B", 500, 5);
    engine.focus("A3");
    engine.focus("B4");
    const snap = engine.snapshot();
    expect(snap.current).toBe("B4");
    a.concat(b).forEach((f) => f());
    engine.resetTouched();
    engine.restore(snap);
    addRow("A", 100, 5, (i) => ({ autoFocus: i === 0 }));
    addRow("B", 500, 5);
    expect(engine.current).toBe("B4");
    expect(engine.zoneLast("A")).toBe("A3");
  });
});

describe("explicit targets and pointer focus", () => {
  it("an explicit nav target drops the anchor: the next Down starts at the landing node", () => {
    engine.registerZone({ id: "bar", kind: "row" });
    engine.registerZone({ id: "kb", kind: "free", leave: "all" });
    // wide input far to the right of the first key column
    add("input", "bar", rc(96, 100, 800, 80), { nav: { down: "k0-0" } });
    for (let r = 0; r < 3; r++)
      for (let c = 0; c < 6; c++) add("k" + r + "-" + c, "kb", rc(96 + c * 80, 300 + r * 88, 72, 80));
    expect(engine.current).toBe("input");
    engine.handleKey("down");
    expect(engine.current).toBe("k0-0");
    engine.handleKey("down");
    expect(engine.current).toBe("k1-0"); // not k1-3 (the input's centre column)
  });

  it("an onEdge string target drops the anchor too", () => {
    engine.registerZone({ id: "bar", kind: "row", onEdge: (d) => (d === "down" ? "k0-0" : undefined) });
    engine.registerZone({ id: "kb", kind: "free", leave: "all" });
    add("input", "bar", rc(96, 100, 800, 80));
    for (let r = 0; r < 3; r++)
      for (let c = 0; c < 6; c++) add("k" + r + "-" + c, "kb", rc(96 + c * 80, 300 + r * 88, 72, 80));
    engine.handleKey("down");
    expect(engine.current).toBe("k0-0");
    engine.handleKey("down");
    expect(engine.current).toBe("k1-0");
  });

  it("pointer-origin focus never reveals; a key move does", () => {
    engine.registerZone({ id: "Z", kind: "row" });
    const el = document.createElement("div");
    const parent = document.createElement("div");
    parent.appendChild(el);
    document.body.appendChild(parent);
    const reveal = vi.fn();
    engine.registerScroller({ el: parent, axis: "x", reveal, by: () => undefined });
    engine.registerNode({ id: "a", zone: "Z", el: document.createElement("div"), getRect: () => rc(0, 0) });
    engine.registerNode({ id: "b", zone: "Z", el, getRect: () => rc(300, 0) });
    engine.focus("b", { pointer: true });
    expect(reveal).not.toHaveBeenCalled();
    engine.focus("a", { quiet: true });
    engine.focus("b");
    expect(reveal).toHaveBeenCalledTimes(1);
  });

  it("measures a card by its media box, not its title lines", () => {
    engine.registerZone({ id: "R", kind: "row" });
    const mk = (id: string, left: number, mediaH: number, totalH: number) => {
      const el = document.createElement("div");
      const m = document.createElement("div");
      m.className = "card-media";
      el.appendChild(m);
      const box = (h: number): DOMRect =>
        ({ left, top: 100, right: left + 200, bottom: 100 + h, width: 200, height: h }) as DOMRect;
      el.getBoundingClientRect = () => box(totalH);
      m.getBoundingClientRect = () => box(mediaH);
      document.body.appendChild(el);
      engine.registerNode({ id, zone: "R", el });
    };
    mk("p", 96, 300, 400);
    engine.registerZone({ id: "S", kind: "row" });
    const below = document.createElement("div");
    below.getBoundingClientRect = () =>
      ({ left: 96, top: 420, right: 296, bottom: 520, width: 200, height: 100 }) as DOMRect;
    document.body.appendChild(below);
    engine.registerNode({ id: "q", zone: "S", el: below });
    engine.focus("p");
    engine.handleKey("down");
    // 420 is below the media box (bottom 400) although inside the full tile (bottom 500)
    expect(engine.current).toBe("q");
  });
});
