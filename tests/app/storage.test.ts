import "./setup";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_SETTINGS, storage } from "../../app/src/platform/storage";

beforeEach(() => localStorage.clear());

describe("settings", () => {
  it("has the documented defaults", () => {
    expect(storage.getSettings()).toEqual({
      autoplay: true,
      skipOpening: false,
      skipEnding: false,
      quality: "auto",
      videoMode: "auto",
      reduceMotion: false,
      keyboard: "own",
    });
  });
  it("merges a patch, persists and notifies", () => {
    const fn = vi.fn();
    const off = storage.subscribeSettings(fn);
    storage.setSettings({ quality: 720, skipOpening: true });
    expect(storage.getSettings()).toMatchObject({ quality: 720, skipOpening: true, autoplay: true });
    expect(fn).toHaveBeenCalledTimes(1);
    off();
    storage.setSettings({ autoplay: false });
    expect(fn).toHaveBeenCalledTimes(1);
  });
  it("ignores values of the wrong type and unknown qualities", () => {
    localStorage.setItem(
      "jutsu.settings",
      JSON.stringify({ autoplay: "yes", quality: 999, videoMode: "weird", skipEnding: true }),
    );
    const s = storage.getSettings();
    expect(s.autoplay).toBe(DEFAULT_SETTINGS.autoplay);
    expect(s.quality).toBe("auto");
    expect(s.videoMode).toBe("auto");
    expect(s.skipEnding).toBe(true);
  });
  it("survives corrupt JSON", () => {
    localStorage.setItem("jutsu.settings", "{not json");
    expect(storage.getSettings()).toEqual(DEFAULT_SETTINGS);
  });
});

describe("session, credentials, caches", () => {
  it("round-trips and signed-in means a login name", () => {
    expect(storage.isSignedIn()).toBe(false);
    storage.setSession({ cookies: [] });
    expect(storage.isSignedIn()).toBe(false);
    storage.setSession({ cookies: [], login: "viewer" });
    expect(storage.isSignedIn()).toBe(true);
    storage.setCred({ login: "viewer", password: "x" });
    expect(storage.getCred()).toEqual({ login: "viewer", password: "x" });
    storage.setCred(null);
    expect(storage.getCred()).toBeNull();
  });
  it("clearAll removes every jutsu.* key and nothing else", () => {
    storage.setSession({ cookies: [], login: "a" });
    storage.setCred({ login: "a", password: "b" });
    storage.setSettings({ quality: 480 });
    storage.setAnon(true);
    storage.setHomeCache({ loggedIn: true, queue: [], newEpisodes: [], recommendations: [] });
    localStorage.setItem("other.key", "1");
    storage.clearAll();
    expect(localStorage.length).toBe(1);
    expect(localStorage.getItem("other.key")).toBe("1");
    expect(storage.getSettings()).toEqual(DEFAULT_SETTINGS);
  });
  it("never throws when storage is broken", () => {
    const spy = vi.spyOn(window.localStorage, "getItem").mockImplementation(() => {
      throw new Error("denied");
    });
    const spy2 = vi.spyOn(window.localStorage, "setItem").mockImplementation(() => {
      throw new Error("quota");
    });
    expect(storage.getSession()).toBeNull();
    expect(() => storage.setSession({ cookies: [] })).not.toThrow();
    expect(storage.getSettings()).toEqual(DEFAULT_SETTINGS);
    spy.mockRestore();
    spy2.mockRestore();
  });
});
