import "./setup";
import { describe, expect, it } from "vitest";
import { parseLaunch } from "../../app/src/platform/launch";

describe("deep-link launch parameters", () => {
  it("play: flat, nested under jutsu, as a JSON string, or a full jut.su URL", () => {
    const want = { action: "play", path: "horimiya/season-2/episode-8.html", slug: "horimiya" };
    expect(parseLaunch({ action: "play", path: "horimiya/season-2/episode-8.html" })).toEqual(want);
    expect(parseLaunch({ jutsu: { action: "play", path: "/horimiya/season-2/episode-8.html" } })).toEqual(
      want,
    );
    expect(
      parseLaunch(
        JSON.stringify({ action: "play", path: "https://jut.su/horimiya/season-2/episode-8.html" }),
      ),
    ).toEqual(want);
    expect(parseLaunch({ action: "play", path: "oneepiece/film-1.html", title: "Ван Пис" })).toEqual({
      action: "play",
      path: "oneepiece/film-1.html",
      slug: "oneepiece",
      title: "Ван Пис",
    });
  });
  it('play with fromStart (also as from_start / "true")', () => {
    const base = { action: "play", path: "horimiya/season-2/episode-6.html" };
    expect(parseLaunch({ ...base, fromStart: true })).toEqual({ ...base, slug: "horimiya", fromStart: true });
    expect(parseLaunch({ ...base, from_start: true })).toMatchObject({ fromStart: true });
    expect(parseLaunch({ ...base, fromStart: "true" })).toMatchObject({ fromStart: true });
    expect(parseLaunch({ ...base, fromStart: false })).not.toHaveProperty("fromStart");
  });
  it("anime and home", () => {
    expect(parseLaunch({ action: "anime", slug: "horimiya" })).toEqual({ action: "anime", slug: "horimiya" });
    expect(parseLaunch({ action: "home" })).toEqual({ action: "home" });
  });
  it("ignores anything else", () => {
    expect(parseLaunch(undefined)).toBeNull();
    expect(parseLaunch("not json")).toBeNull();
    expect(parseLaunch({})).toBeNull();
    expect(parseLaunch({ action: "play", path: "../../etc/passwd" })).toBeNull();
    expect(parseLaunch({ action: "play", path: "https://evil.example/x/episode-1.html" })).toBeNull();
    expect(parseLaunch({ action: "anime", slug: "Bad Slug" })).toBeNull();
    expect(parseLaunch({ action: "rm" })).toBeNull();
  });
});

describe("relaunch brings the app to the front", () => {
  it("calls PalmSystem.activate", async () => {
    const { bringToFront } = await import("../../app/src/platform/env");
    let n = 0;
    (window as unknown as { PalmSystem: unknown }).PalmSystem = { activate: () => n++ };
    bringToFront();
    expect(n).toBe(1);
    delete (window as unknown as { PalmSystem?: unknown }).PalmSystem;
  });
});
