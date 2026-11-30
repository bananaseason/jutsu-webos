import "../setup";
import { render } from "preact";
import { act } from "preact/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../../../app/src/app";
import { nav } from "../../../app/src/nav";
import { setTransport } from "../../../app/src/platform/bridge";
import { dispatchKey } from "../../../app/src/platform/keys";
import { storage } from "../../../app/src/platform/storage";
import { IDLE_DIM_MS, IDLE_LEAVE_MS } from "../../../app/src/player/Player";
import { seekFraction } from "../../../app/src/player/osd/Osd";
import type { KeyName } from "../../../app/src/platform/keys";

// the real player, placeholders for the screens around it (their data loading is not under test here)
vi.mock("../../../app/src/screens", async () => {
  const base = await import("../placeholder-screens");
  const { Player } = await import("../../../app/src/player/Player");
  return { screens: { ...base.screens, player: Player } };
});

const wait = (ms = 10) => new Promise((r) => setTimeout(r, ms));
let root: HTMLElement;
const calls: Array<{ method: string; params: Record<string, unknown> }> = [];
let episodeReply: (path: string) => Record<string, unknown>;

function ep(path: string, over: Record<string, unknown> = {}) {
  return {
    ok: true,
    data: {
      path,
      slug: "demo",
      animeTitle: "Демо",
      label: "Демо 3 серия",
      number: 3,
      season: 1,
      pviewId: "1",
      category: "1",
      durationS: 600,
      nextPath: "demo/season-1/episode-4.html",
      sources: [
        { quality: 1080, url: "https://v/1080.mp4" },
        { quality: 720, url: "https://v/720.mp4" },
      ],
      ua: "UA",
      ...over,
    },
  };
}

async function settle(ms = 15) {
  for (let i = 0; i < 3; i++)
    await act(async () => {
      await wait(ms);
    });
}

async function press(key: KeyName, repeat = false) {
  await act(async () => {
    dispatchKey({ key, repeat, event: null });
    await wait(5);
  });
}

function video(): HTMLVideoElement {
  return root.querySelector("video") as HTMLVideoElement;
}

beforeEach(async () => {
  localStorage.clear();
  calls.length = 0;
  episodeReply = (path) => ep(path);
  setTransport(async (method, params) => {
    calls.push({ method, params });
    if (method === "episode") return episodeReply(String(params.path));
    return { ok: true, data: { sent: true, reply: "ok" } };
  });
  vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(() => Promise.resolve());
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => undefined);
  vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => undefined);
  document.body.innerHTML = '<div id="root"></div>';
  root = document.getElementById("root") as HTMLElement;
  nav.reset("home");
  await act(async () => {
    render(<App />, root);
  });
});

afterEach(() => {
  render(null, root);
  nav.reset("home");
  setTransport(null);
  vi.restoreAllMocks();
});

describe("Player screen", () => {
  it("loads the episode with the TV's UA, plays on one <video> and shows the OSD on OK", async () => {
    act(() => nav.push("player", { path: "demo/season-1/episode-3.html" }));
    await settle();
    expect(calls[0].method).toBe("episode");
    expect(calls[0].params.ua).toBe(navigator.userAgent);
    expect(root.querySelectorAll("video")).toHaveLength(1);
    expect(video().getAttribute("src")).toBe("https://v/1080.mp4");
    expect(root.querySelector(".osd")).toBeNull();
    await press("enter"); // OSD hidden: OK = pause/play and shows the OSD
    expect(root.querySelector(".osd.is-visible")).not.toBeNull();
    expect(root.querySelector(".osd-title")?.textContent).toBe("Демо");
    expect(root.querySelector(".osd-sub")?.textContent).toBe("Сезон 1 · Серия 3");
    expect(root.querySelector("[data-fid=p-next]")).not.toBeNull(); // a next episode exists
    expect(root.querySelector("[data-fid=p-all]")).not.toBeNull();
  });

  it("Back hides the OSD first, then leaves for the anime page", async () => {
    act(() => nav.push("player", { path: "demo/season-1/episode-3.html" }));
    await settle();
    await press("up");
    expect(root.querySelector(".osd.is-visible")).not.toBeNull();
    await press("back");
    expect(root.querySelector(".osd.is-visible")).toBeNull();
    expect(nav.current()?.name).toBe("player");
    await press("back");
    await settle();
    expect(nav.current()?.name).toBe("anime");
    expect(nav.current()?.props.slug).toBe("demo");
    expect(root.querySelector("video")).toBeNull();
  });

  it("Stop leaves at once; Back returns to an anime page below the player", async () => {
    nav.reset("home");
    act(() => nav.push("anime", { slug: "demo" }));
    act(() => nav.push("player", { path: "demo/season-1/episode-3.html" }));
    await settle();
    await press("stop");
    await settle();
    expect(nav.stack().map((e) => e.name)).toEqual(["home", "anime"]);
  });

  it("a Jutsu+ gated episode shows the error state with the sign-up text and no <video> source", async () => {
    episodeReply = () => ({ ok: false, code: "gated", message: "plus" });
    act(() => nav.push("player", { path: "demo/season-1/episode-3.html" }));
    await settle();
    expect(root.querySelector(".error-title")?.textContent).toBe("Нужен Jutsu+");
    expect(video().getAttribute("src")).toBeNull();
    await press("enter"); // the primary action: choose another episode
    await settle();
    expect(nav.current()?.name).toBe("anime");
  });

  it("a network error offers «Повторить», which fetches the episode again", async () => {
    let n = 0;
    episodeReply = (path) => (n++ === 0 ? { ok: false, code: "network", message: "x" } : ep(path));
    act(() => nav.push("player", { path: "demo/season-1/episode-3.html" }));
    await settle();
    expect(root.querySelector(".error-title")?.textContent).toBe("Нет связи с jut.su");
    await press("enter");
    await settle(40);
    expect(root.querySelector(".error-title")).toBeNull();
    expect(video().getAttribute("src")).toBe("https://v/1080.mp4");
  });

  it("an expired session shows the sign-in CTA", async () => {
    episodeReply = () => ({ ok: false, code: "login_required", message: "x" });
    act(() => nav.push("player", { path: "demo/season-1/episode-3.html" }));
    await settle(40);
    expect(root.querySelector(".error-title")?.textContent).toBe("Нужно войти снова");
    await press("enter");
    await settle();
    expect(nav.current()?.name).toBe("login");
  });

  it("the next episode reuses the same <video> element and carries autoplayChain", async () => {
    act(() => nav.push("player", { path: "demo/season-1/episode-3.html" }));
    await settle();
    const first = video();
    await press("chUp");
    await settle(40);
    expect(nav.current()?.name).toBe("player");
    expect(nav.current()?.props).toMatchObject({
      path: "demo/season-1/episode-4.html",
      autoplayChain: 0,
      firstPath: "demo/season-1/episode-3.html",
    });
    expect(root.querySelectorAll("video")).toHaveLength(1);
    expect(video()).toBe(first);
    expect(video().getAttribute("src")).toBe("https://v/1080.mp4");
  });

  it("an anonymous viewer gets «Войдите, чтобы смотреть» with «Войти» / «Назад», not the expired-session error", async () => {
    storage.setAnon(true);
    episodeReply = () => ({ ok: false, code: "login_required", message: "x" });
    act(() => nav.push("anime", { slug: "demo" }));
    act(() => nav.push("player", { path: "demo/season-1/episode-3.html" }));
    await settle(40);
    expect(root.querySelector(".error-title")?.textContent).toBe("Войдите, чтобы смотреть");
    expect(root.textContent).not.toContain("Сессия jut.su истекла");
    expect(root.querySelector("[data-focus]")?.textContent).toBe("Войти");
    await press("back");
    await settle();
    expect(nav.current()?.name).toBe("anime");
  });

  it("with the OSD open the skip toast is the one «Пропустить» control and takes focus; the OSD row has none", async () => {
    episodeReply = (path) => ep(path, { introStartS: 0, introEndS: 90 });
    act(() => nav.push("player", { path: "demo/season-1/episode-3.html" }));
    await settle();
    const v = video();
    Object.defineProperty(v, "duration", { value: 600, configurable: true });
    Object.defineProperty(v, "paused", { value: false, configurable: true });
    Object.defineProperty(v, "currentTime", { value: 20, writable: true, configurable: true });
    await act(async () => {
      v.dispatchEvent(new Event("loadedmetadata"));
      v.dispatchEvent(new Event("timeupdate"));
      await wait(300);
    });
    expect(root.querySelector(".skip-toast.is-visible")).not.toBeNull();
    await press("up"); // opens the OSD
    expect(root.querySelectorAll(".osd .btn-primary")).toHaveLength(0);
    expect(root.querySelector("[data-fid=p-skip]")).not.toBeNull();
    expect(root.querySelector("[data-focus]")?.getAttribute("data-fid")).toBe("p-skip");
  });

  it("OLED: the last-episode card goes black after a minute and the player leaves after ten minutes", async () => {
    episodeReply = (path) => ep(path, { nextPath: undefined });
    act(() => nav.push("anime", { slug: "demo" }));
    act(() => nav.push("player", { path: "demo/season-1/episode-3.html" }));
    await settle();
    vi.useFakeTimers();
    try {
      act(() => {
        video().dispatchEvent(new Event("ended"));
      });
      expect(root.querySelector(".end-title")?.textContent).toBe("Это последняя вышедшая серия");
      expect(root.querySelector(".player.is-idle")).toBeNull();
      act(() => {
        vi.advanceTimersByTime(IDLE_DIM_MS + 10);
      });
      expect(root.querySelector(".player.is-idle")).not.toBeNull();
      act(() => {
        dispatchKey({ key: "enter", repeat: false, event: null }); // the first key only wakes the screen
      });
      expect(root.querySelector(".player.is-idle")).toBeNull();
      expect(nav.current()?.name).toBe("player");
      act(() => {
        vi.advanceTimersByTime(IDLE_DIM_MS + 10);
      });
      expect(root.querySelector(".player.is-idle")).not.toBeNull();
      act(() => {
        vi.advanceTimersByTime(IDLE_LEAVE_MS);
      });
      expect(nav.current()?.name).toBe("anime");
    } finally {
      vi.useRealTimers();
    }
  });

  it("«Отмена» on the next-episode card returns to the anime page focused on the next episode", async () => {
    act(() => nav.push("anime", { slug: "demo" }));
    act(() => nav.push("player", { path: "demo/season-1/episode-3.html" }));
    await settle();
    vi.useFakeTimers();
    try {
      act(() => {
        video().dispatchEvent(new Event("ended"));
      });
      expect(root.querySelector(".next-card")).not.toBeNull();
      act(() => {
        dispatchKey({ key: "back", repeat: false, event: null });
      });
      expect(nav.current()?.name).toBe("anime");
      expect(nav.current()?.props.episodePath).toBe("demo/season-1/episode-4.html");
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("seek bar pointer", () => {
  it("a click position maps to a share of the bar, clamped", () => {
    expect(seekFraction(150, 100, 200)).toBe(0.25);
    expect(seekFraction(50, 100, 200)).toBe(0);
    expect(seekFraction(900, 100, 200)).toBe(1);
    expect(seekFraction(5, 0, 0)).toBe(0);
  });
});
