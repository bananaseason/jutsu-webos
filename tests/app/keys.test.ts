import "./setup";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { engine } from "../../app/src/focus/engine";
import { dispatchKey, installKeys, normalizeKey, onKey } from "../../app/src/platform/keys";
import type { KeyInfo } from "../../app/src/platform/keys";

const ev = (keyCode: number, key = "") => ({ keyCode, key, repeat: false });

describe("normalizeKey", () => {
  it("maps the webOS remote codes", () => {
    const names: Record<number, string> = {
      37: "left",
      38: "up",
      39: "right",
      40: "down",
      13: "enter",
      461: "back",
      415: "play",
      19: "pause",
      413: "stop",
      417: "ff",
      412: "rw",
      403: "red",
      404: "green",
      405: "yellow",
      406: "blue",
      33: "chUp",
      34: "chDown",
      427: "chUp",
      428: "chDown",
    };
    for (const code of Object.keys(names))
      expect(normalizeKey(ev(Number(code)), false)?.key).toBe(names[Number(code)]);
  });
  it("digits", () => {
    expect(normalizeKey(ev(53), false)).toMatchObject({ key: "digit", digit: 5 });
    expect(normalizeKey(ev(96), false)).toMatchObject({ key: "digit", digit: 0 });
  });
  it("Escape/Backspace are Back only in desktop dev", () => {
    expect(normalizeKey(ev(27), true)?.key).toBe("back");
    expect(normalizeKey(ev(8), true)?.key).toBe("back");
    expect(normalizeKey(ev(27), false)).toBeNull();
    expect(normalizeKey(ev(8), false)).toBeNull();
  });
  it("falls back to KeyboardEvent.key names", () => {
    expect(normalizeKey(ev(0, "ArrowLeft"), false)?.key).toBe("left");
    expect(normalizeKey(ev(1234), false)).toBeNull();
  });
});

describe("dispatch order", () => {
  const k = (key: KeyInfo["key"]): KeyInfo => ({ key, repeat: false, event: null });
  const offs: Array<() => void> = [];
  afterEach(() => {
    offs.splice(0).forEach((f) => f());
  });
  beforeEach(() => {
    vi.spyOn(engine, "handleKey").mockReturnValue(true);
  });
  afterEach(() => vi.restoreAllMocks());

  it("before handlers precede the engine; after handlers only see what the engine left", () => {
    const calls: string[] = [];
    offs.push(onKey(() => (calls.push("before"), false), "before"));
    offs.push(onKey(() => (calls.push("after"), true), "after"));
    dispatchKey(k("down"));
    expect(calls).toEqual(["before"]); // engine consumed it
    expect(engine.handleKey).toHaveBeenCalled();
    calls.length = 0;
    dispatchKey(k("back")); // not an engine key
    expect(calls).toEqual(["before", "after"]);
  });

  it("a before handler can consume arrows", () => {
    offs.push(onKey(() => true, "before"));
    dispatchKey(k("left"));
    expect(engine.handleKey).not.toHaveBeenCalled();
  });

  it("latest registered runs first; fallback handlers run last", () => {
    const calls: string[] = [];
    offs.push(onKey(() => (calls.push("fallback"), true), "after", true));
    offs.push(onKey(() => (calls.push("screen"), false)));
    offs.push(onKey(() => (calls.push("dialog"), false)));
    dispatchKey(k("back"));
    expect(calls).toEqual(["dialog", "screen", "fallback"]);
  });
});

describe("installKeys", () => {
  it("handles keys on the document, but leaves typing in a real input alone (except Back)", () => {
    const off = installKeys(document);
    const seen: string[] = [];
    const unsub = onKey((k) => (seen.push(k.key), true));
    const input = document.createElement("input");
    document.body.appendChild(input);
    const fire = (target: Element, keyCode: number) => {
      const e = new KeyboardEvent("keydown", {
        keyCode,
        bubbles: true,
        cancelable: true,
      } as KeyboardEventInit);
      Object.defineProperty(e, "keyCode", { value: keyCode });
      target.dispatchEvent(e);
      return e.defaultPrevented;
    };
    expect(fire(document.body, 461)).toBe(true);
    expect(fire(input, 40)).toBe(false);
    expect(fire(input, 13)).toBe(false);
    expect(fire(input, 461)).toBe(true);
    expect(seen).toEqual(["back", "back"]);
    unsub();
    off();
  });
});
