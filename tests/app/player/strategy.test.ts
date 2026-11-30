import { describe, expect, it } from "vitest";
import { afterEarlyError, firstAttempt } from "../../../app/src/player/strategy";

const SOURCES = [
  { quality: 1080, url: "u1080" },
  { quality: 720, url: "u720" },
  { quality: 480, url: "u480" },
];

describe("strategy", () => {
  it("auto and direct start direct, proxy starts through the proxy", () => {
    expect(firstAttempt("auto", SOURCES, "auto")).toEqual({ transport: "direct", source: SOURCES[0] });
    expect(firstAttempt("direct", SOURCES, 720)?.source.quality).toBe(720);
    expect(firstAttempt("proxy", SOURCES, "auto")?.transport).toBe("proxy");
    expect(firstAttempt("auto", [], "auto")).toBeNull();
  });

  it("auto: direct error → the same source through the proxy → one lower quality → give up", () => {
    const a1 = firstAttempt("auto", SOURCES, "auto")!;
    const a2 = afterEarlyError(a1, "auto", SOURCES, false)!;
    expect(a2.attempt).toEqual({ transport: "proxy", source: SOURCES[0] });
    expect(a2.lowered).toBe(false);
    const a3 = afterEarlyError(a2.attempt, "auto", SOURCES, false)!;
    expect(a3.attempt).toEqual({ transport: "proxy", source: SOURCES[1] });
    expect(a3.lowered).toBe(true);
    expect(afterEarlyError(a3.attempt, "auto", SOURCES, true)).toBeNull();
  });

  it("fixed modes only try one lower quality", () => {
    const d = firstAttempt("direct", SOURCES, "auto")!;
    const n = afterEarlyError(d, "direct", SOURCES, false)!;
    expect(n.attempt.transport).toBe("direct");
    expect(n.attempt.source.quality).toBe(720);
    expect(afterEarlyError(n.attempt, "direct", SOURCES, true)).toBeNull();
  });

  it("the lowest quality has nothing lower", () => {
    const low = { transport: "proxy" as const, source: SOURCES[2] };
    expect(afterEarlyError(low, "auto", SOURCES, false)).toBeNull();
  });
});
