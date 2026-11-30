import "./setup";
import { render } from "preact";
import { act } from "preact/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../../app/src/app";
import { engine } from "../../app/src/focus/engine";
import { nav } from "../../app/src/nav";

vi.mock("../../app/src/screens", () => import("./placeholder-screens"));

const wait = (ms = 10) => new Promise((r) => setTimeout(r, ms));
let root: HTMLElement;

async function settle() {
  await act(async () => {
    await wait(15);
  });
}

beforeEach(async () => {
  localStorage.clear();
  document.body.innerHTML = '<div id="root"></div>';
  root = document.getElementById("root") as HTMLElement;
  nav.reset("home");
  await act(async () => {
    render(<App />, root);
  });
  await settle();
});

afterEach(() => {
  render(null, root);
  nav.reset("home");
});

describe("screen stack", () => {
  it("push shows the new screen, back returns to the old one with its focus", async () => {
    expect(engine.current).toBe("ph-open"); // the screen's autoFocus
    engine.focus("ph-p-3");
    act(() => nav.push("anime", { slug: "x" }));
    await settle();
    expect(nav.stack().map((e) => e.name)).toEqual(["home", "anime"]);
    expect(root.querySelector(".placeholder .title")?.textContent).toBe("anime");
    expect(engine.current).toBe("ph-open"); // fresh screen: its own initial focus
    act(() => void nav.back());
    await settle();
    expect(root.querySelector(".placeholder .title")?.textContent).toBe("home");
    expect(engine.current).toBe("ph-p-3"); // Back restores the focused tile
  });

  it("tabs reset the stack to Home + the tab; Back from a tab goes Home", async () => {
    act(() => nav.tab("settings"));
    await settle();
    expect(nav.stack().map((e) => e.name)).toEqual(["home", "settings"]);
    expect(root.querySelector(".topbar")).not.toBeNull();
    act(() => void nav.back());
    await settle();
    expect(nav.current()?.name).toBe("home");
  });

  it("colour keys: red = Search, green = Catalogue, blue = Settings", async () => {
    const press = async (code: number) => {
      await act(async () => {
        const e = new KeyboardEvent("keydown", { bubbles: true, cancelable: true });
        Object.defineProperty(e, "keyCode", { value: code });
        document.dispatchEvent(e);
      });
    };
    const { installKeys } = await import("../../app/src/platform/keys");
    const off = installKeys(document);
    await press(403);
    expect(nav.current()?.name).toBe("search");
    await press(404);
    expect(nav.current()?.name).toBe("catalog");
    await press(406);
    expect(nav.current()?.name).toBe("settings");
    off();
  });
});
