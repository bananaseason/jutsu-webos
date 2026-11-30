import "./setup";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { engine } from "../../app/src/focus/engine";
import { installPointer, pointer } from "../../app/src/platform/pointer";

let off: () => void;

function node(id: string): HTMLElement {
  const el = document.createElement("div");
  el.setAttribute("data-fid", id);
  document.body.appendChild(el);
  engine.registerNode({ id, zone: "z", el, getRect: () => ({ left: 0, top: 0, right: 1, bottom: 1 }) });
  return el;
}

function move(el: Element, x: number, y: number) {
  el.dispatchEvent(new MouseEvent("mousemove", { clientX: x, clientY: y, bubbles: true }));
}

beforeEach(() => {
  document.body.innerHTML = "";
  engine.syncSettle = true;
  off = installPointer(document);
});
afterEach(() => {
  off();
  pointer.leave();
});

describe("pointer", () => {
  it("a real mouse move enters pointer mode and focuses the element under the cursor", () => {
    node("a");
    const b = node("b");
    move(b, 10, 10);
    expect(pointer.active()).toBe(true);
    expect(document.body.classList.contains("pointer-mode")).toBe(true);
    expect(engine.current).toBe("b");
  });

  it("a mouse event with unchanged coordinates (content moved under a still cursor) is ignored", () => {
    const a = node("a");
    const b = node("b");
    move(a, 5, 5);
    expect(engine.current).toBe("a");
    move(b, 5, 5);
    expect(engine.current).toBe("a");
    move(b, 6, 5);
    expect(engine.current).toBe("b");
  });

  it("leaving all elements does not blur", () => {
    const a = node("a");
    move(a, 1, 1);
    move(document.body, 900, 900);
    expect(engine.current).toBe("a");
  });

  it("webOS cursorStateChange toggles the mode (detail.visibility)", () => {
    document.dispatchEvent(new CustomEvent("cursorStateChange", { detail: { visibility: true } }));
    expect(document.body.classList.contains("pointer-mode")).toBe(true);
    document.dispatchEvent(new CustomEvent("cursorStateChange", { detail: { visibility: false } }));
    expect(document.body.classList.contains("pointer-mode")).toBe(false);
  });

  it("arrow keys leave pointer mode", async () => {
    document.dispatchEvent(new CustomEvent("cursorStateChange", { detail: { visibility: true } }));
    const { dispatchKey } = await import("../../app/src/platform/keys");
    dispatchKey({ key: "left", repeat: false, event: null });
    expect(pointer.active()).toBe(false);
  });

  it("the wheel scrolls the scroller under the pointer by one notch", () => {
    const el = document.createElement("div");
    const child = document.createElement("div");
    el.appendChild(child);
    document.body.appendChild(el);
    const by = vi.fn();
    engine.registerScroller({ el, axis: "x", reveal: () => undefined, by });
    child.dispatchEvent(new WheelEvent("wheel", { deltaY: 120, bubbles: true, cancelable: true }));
    child.dispatchEvent(new WheelEvent("wheel", { deltaY: -120, bubbles: true, cancelable: true }));
    expect(by.mock.calls).toEqual([[1], [-1]]);
  });
});
