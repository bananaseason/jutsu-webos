import "./setup";
import { render } from "preact";
import { act } from "preact/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../../app/src/app";
import { engine } from "../../app/src/focus/engine";
import { nav } from "../../app/src/nav";
import { setTransport } from "../../app/src/platform/bridge";
import { installKeys } from "../../app/src/platform/keys";
import { storage } from "../../app/src/platform/storage";
import { timing } from "../../app/src/screens/pairing";

const KEYS: Record<string, number> = { up: 38, down: 40, left: 37, right: 39, enter: 13, back: 461 };
vi.mock("../../app/src/screens", () => import("./placeholder-screens"));

const wait = (ms = 10) => new Promise((r) => setTimeout(r, ms));

// jsdom has no layout: give every focusable a position from its DOM data so spatial moves work
function layout() {
  const rects: Record<string, [number, number, number, number]> = {
    "f-login": [96, 400, 800, 488],
    "f-password": [96, 540, 800, 628],
    "f-eye": [716, 540, 796, 620],
    "f-submit": [96, 730, 800, 818],
    "f-anon": [96, 880, 800, 960],
    "f-kbd-mode": [96, 960, 800, 1040],
    "f-remote": [864, 640, 1500, 720],
    "f-phone": [864, 640, 1500, 720],
  };
  document.querySelectorAll<HTMLElement>("[data-fid]").forEach((el) => {
    const id = el.getAttribute("data-fid") as string;
    let r = rects[id];
    if (!r) {
      const m = /^kbd-(\d)-(\d+)$/.exec(id);
      if (m)
        r = [
          864 + Number(m[2]) * 80,
          160 + Number(m[1]) * 88,
          864 + Number(m[2]) * 80 + 72,
          240 + Number(m[1]) * 88,
        ];
    }
    if (r)
      el.getBoundingClientRect = () =>
        ({
          left: r[0],
          top: r[1],
          right: r[2],
          bottom: r[3],
          width: r[2] - r[0],
          height: r[3] - r[1],
          x: r[0],
          y: r[1],
          toJSON() {},
        }) as DOMRect;
  });
}

async function press(name: keyof typeof KEYS, n = 1) {
  for (let i = 0; i < n; i++) {
    await act(async () => {
      layout();
      const e = new KeyboardEvent("keydown", { bubbles: true, cancelable: true });
      Object.defineProperty(e, "keyCode", { value: KEYS[name] });
      document.dispatchEvent(e);
      await wait(2);
    });
    await act(async () => {
      layout();
      await wait(5);
    });
  }
}

let root: HTMLElement;
let off: () => void;
let sent: Array<{ method: string; params: Record<string, unknown> }>;
let pairSent: Array<{ method: string; params: Record<string, unknown> }>;
let loginReply: () => unknown;
let pairPoll: () => unknown;
let pairStartReply: () => unknown;
const PAIR_URL = "http://192.168.1.50:47800/p/ABCD2345";

beforeEach(async () => {
  localStorage.clear();
  sent = [];
  pairSent = [];
  pairPoll = () => ({ ok: true, data: { state: "waiting" } });
  pairStartReply = () => ({
    ok: true,
    data: { url: PAIR_URL, code: "ABCD2345", expiresAt: Date.now() + 300000 },
  });
  timing.pollMs = 15;
  loginReply = () => ({ ok: true, data: { login: "ф" }, session: { cookies: [] } });
  setTransport((method, params) => {
    if (method.indexOf("pair") === 0) {
      pairSent.push({ method, params });
      const r =
        method === "pairStart"
          ? pairStartReply()
          : method === "pairPoll"
            ? pairPoll()
            : { ok: true, data: {} };
      return Promise.resolve(r as never);
    }
    sent.push({ method, params });
    return Promise.resolve((method === "login" ? loginReply() : { ok: true, data: {} }) as never);
  });
  document.body.innerHTML = '<div id="root"></div>';
  root = document.getElementById("root") as HTMLElement;
  off = installKeys(document);
  nav.reset("login");
  await act(async () => {
    render(<App />, root);
    await wait(10);
  });
  await act(async () => {
    layout();
    await wait(10);
  });
});

afterEach(() => {
  off();
  render(null, root);
  setTransport(null);
  nav.reset("login");
});

const text = (sel: string) => (root.querySelector(sel) as HTMLElement | null)?.textContent || "";

describe("Login screen", () => {
  it("starts with the login field focused and the QR card instead of the keyboard", () => {
    expect(engine.current).toBe("f-login");
    expect(root.querySelector(".kbd")).toBeNull();
    expect(text(".login-phone-title")).toBe("Войти с телефона");
    expect(root.querySelectorAll(".login-steps li").length).toBe(3);
    expect(text(".login-phone-url")).toBe("192.168.1.50:47800/p/ABCD2345");
    expect(root.querySelector(".qr-card svg path")?.getAttribute("d")).toMatch(/^M\d/);
    expect(text(".display")).toBe("Вход в jut.su");
    expect(pairSent[0]).toMatchObject({ method: "pairStart" });
  });

  it("OK on a field swaps the QR for the keyboard (Latin first) and stops pairing; the link brings the QR back", async () => {
    await press("enter");
    expect(root.querySelector(".qr-card")).toBeNull();
    expect(root.querySelector(".kbd")).not.toBeNull();
    expect(engine.zoneOf(engine.current)).toBe("kbd");
    expect(root.querySelector(".kbd-row:nth-child(2)")?.textContent).toMatch(/^qwerty/);
    expect(pairSent.map((p) => p.method)).toContain("pairStop");
    await press("down", 4); // starts on the first letter row
    // → the «Войти через телефон» link below the keyboard
    expect(engine.current).toBe("f-phone");
    await press("enter");
    expect(root.querySelector(".kbd")).toBeNull();
    expect(root.querySelector(".qr-card")).not.toBeNull();
    expect(engine.current).toBe("f-login");
  });

  it("«Ввести с пульта» opens the keyboard on its first letter key", async () => {
    await press("right");
    expect(engine.current).toBe("f-remote");
    await press("enter");
    expect(root.querySelector(".kbd")).not.toBeNull();
    expect(engine.current).toBe("kbd-1-0");
  });

  it("Down from «Ввести с пульта» and from «Войти через телефон» goes to the control below", async () => {
    await press("right");
    expect(engine.current).toBe("f-remote");
    await press("down");
    expect(engine.current).toBe("f-anon");
    await press("up");
    await press("up");
    await press("up");
    await press("up");
    await press("enter"); // login field → keyboard
    await press("down", 4);
    expect(engine.current).toBe("f-phone");
    await press("down");
    expect(engine.current).toBe("f-anon");
  });

  it("there is no «remember» checkbox", () => {
    expect(root.querySelector("[data-fid=f-remember]")).toBeNull();
  });

  it("the QR card dims after two minutes without input and any key restores it", async () => {
    vi.useFakeTimers();
    try {
      await act(async () => {
        nav.reset("home");
        nav.reset("login");
        await vi.advanceTimersByTimeAsync(50);
      });
      const card = () => root.querySelector(".qr-card") as HTMLElement;
      expect(card().classList.contains("is-dim")).toBe(false);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(121000);
      });
      expect(card().classList.contains("is-dim")).toBe(true);
      await act(async () => {
        window.dispatchEvent(new KeyboardEvent("keydown", { keyCode: 39 }));
        await vi.advanceTimersByTimeAsync(10);
      });
      expect(card().classList.contains("is-dim")).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it("the keyboard publishes its colour keys to the hint bar", async () => {
    await press("enter");
    const hints = Array.from(root.querySelectorAll(".hintbar .hint")).map((h) => h.textContent);
    expect(hints).toEqual(["Очистить", "Далее", "Стереть", "RU/EN"]);
  });

  it("no QR when the service cannot pair: the keyboard shows at once, silently", async () => {
    pairStartReply = () => ({ ok: false, code: "network", message: "no LAN" });
    await act(async () => {
      nav.reset("home");
      nav.reset("login");
      await wait(10);
    });
    await act(async () => {
      await wait(30);
    });
    expect(root.querySelector(".qr-card")).toBeNull();
    expect(root.querySelector(".kbd")).not.toBeNull();
    expect(text(".login-error")).toBe("");
    expect(root.querySelector("#f-phone,[data-fid=f-phone]")).toBeNull();
  });

  it("phone sign-in: the credentials arrive, the TV signs in, remembers them, tells the phone and goes Home", async () => {
    pairPoll = () => ({ ok: true, data: { state: "received", login: "phoneuser", password: "ph0nepw" } });
    await act(async () => {
      await wait(80);
    });
    expect(sent.map((s) => s.method)).toEqual(["login"]);
    expect(sent[0].params).toMatchObject({ login: "phoneuser", password: "ph0nepw" });
    expect(storage.getCred()).toEqual({ login: "phoneuser", password: "ph0nepw" });
    expect(storage.isSignedIn()).toBe(true);
    expect(pairSent.filter((p) => p.method === "pairResult")).toEqual([
      { method: "pairResult", params: expect.objectContaining({ code: "ABCD2345", ok: true }) },
    ]);
    expect(nav.current()?.name).toBe("home");
    expect(pairSent.map((p) => p.method)).toContain("pairStop");
  });

  it("phone sign-in with a wrong password: error on the TV, the phone told, polling resumes with a fresh code", async () => {
    loginReply = () => ({ ok: false, code: "auth_failed", message: "bad" });
    let polls = 0;
    pairPoll = () =>
      ++polls === 1
        ? { ok: true, data: { state: "received", login: "u", password: "wrong" } }
        : { ok: true, data: { state: "waiting" } };
    await act(async () => {
      await wait(120);
    });
    expect(text(".login-error")).toBe("Неверный логин или пароль");
    const result = pairSent.find((p) => p.method === "pairResult");
    expect(result?.params).toMatchObject({
      code: "ABCD2345",
      ok: false,
      message: "Неверный логин или пароль — попробуйте ещё раз",
    });
    expect(pairSent.filter((p) => p.method === "pairStart").length).toBe(2); // a fresh code after the failure
    expect(polls).toBeGreaterThan(1); // polling resumed
    expect(nav.current()?.name).toBe("login");
    expect(storage.isSignedIn()).toBe(false);
    expect(root.querySelector(".qr-card svg")).not.toBeNull();
  });

  it("types with the on-screen keyboard into the active field and logs in", async () => {
    await press("enter"); // OK on the field → the keyboard replaces the QR card
    expect(engine.zoneOf(engine.current)).toBe("kbd");
    await press("enter"); // the key on the login field's line
    const first = text(".field-value");
    expect(first.length).toBe(1);
    await press("back"); // keyboard → field
    expect(engine.current).toBe("f-login");
    await press("down");
    expect(engine.current).toBe("f-password");
    await press("right", 2); // eye → keyboard
    await press("enter");
    await press("back");
    await press("down"); // password → submit
    expect(engine.current).toBe("f-submit");
    await press("enter");
    await act(async () => {
      await wait(20);
    });
    expect(sent.map((s) => s.method)).toEqual(["login"]);
    expect(sent[0].params).toMatchObject({ login: first, password: first });
    expect(storage.getSession()?.login).toBe("ф"); // the fake service answers with login «ф»
    expect(storage.getCred()).toEqual({ login: first, password: first }); // remembering is always on
    expect(nav.current()?.name).toBe("home");
  });

  it("empty fields: error, no request", async () => {
    const trail: Array<string | null> = [];
    for (let i = 0; i < 3; i++) {
      await press("down");
      trail.push(engine.current);
    }
    expect(trail).toEqual(["f-password", "f-submit", "f-anon"]);
    await press("up"); // back to «Войти»
    await press("enter");
    expect(text(".login-error")).toBe("Заполните логин и пароль");
    expect(sent.length).toBe(0);
  });

  it("wrong password: message, password cleared, stays on sign-in", async () => {
    loginReply = () => ({ ok: false, code: "auth_failed", message: "bad" });
    await press("enter");
    await press("enter");
    await press("back");
    await press("down");
    await press("right", 2);
    await press("enter");
    await press("back");
    await press("down");
    await press("enter");
    await act(async () => {
      await wait(20);
    });
    expect(text(".login-error")).toBe("Неверный логин или пароль");
    expect(nav.current()?.name).toBe("login");
    expect(storage.isSignedIn()).toBe(false);
    expect(root.querySelectorAll(".field-value").length).toBe(1); // only the login is left
  });

  it("anonymous browsing goes Home without a session", async () => {
    await press("down", 3);
    expect(engine.current).toBe("f-anon");
    await press("enter");
    expect(nav.current()?.name).toBe("home");
    expect(storage.getAnon()).toBe(true);
    expect(storage.isSignedIn()).toBe(false);
  });

  it("Back on the sign-in screen asks before leaving the app (trap dialog)", async () => {
    await press("back");
    expect(root.querySelector(".dialog")).not.toBeNull();
    expect(engine.current).toBe("dlg-no");
    await press("right");
    expect(engine.current).toBe("dlg-no"); // trapped
    await press("back");
    expect(root.querySelector(".dialog")).toBeNull();
    await act(async () => {
      await wait(10);
    });
    expect(engine.current).toBe("f-login");
  });
});
