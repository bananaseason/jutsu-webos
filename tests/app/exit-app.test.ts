import "./setup";
import { afterEach, describe, expect, it, vi } from "vitest";
import { exitApp } from "../../app/src/platform/env";

type W = { PalmSystem?: unknown; webOS?: unknown; close: () => void };
const w = window as unknown as W;

afterEach(() => {
  delete w.PalmSystem;
  delete w.webOS;
  vi.restoreAllMocks();
});

describe("exitApp", () => {
  it("prefers PalmSystem.platformBack (native on webOS 4)", () => {
    const palm = vi.fn();
    const lib = vi.fn();
    const close = vi.spyOn(window, "close").mockImplementation(() => undefined);
    w.PalmSystem = { platformBack: palm };
    w.webOS = { platformBack: lib };
    exitApp();
    expect(palm).toHaveBeenCalledTimes(1);
    expect(lib).not.toHaveBeenCalled();
    expect(close).not.toHaveBeenCalled();
  });

  it("then webOS.platformBack, then window.close()", () => {
    const lib = vi.fn();
    const close = vi.spyOn(window, "close").mockImplementation(() => undefined);
    w.webOS = { platformBack: lib };
    exitApp();
    expect(lib).toHaveBeenCalledTimes(1);
    expect(close).not.toHaveBeenCalled();
    delete w.webOS;
    exitApp();
    expect(close).toHaveBeenCalledTimes(1);
  });
});
