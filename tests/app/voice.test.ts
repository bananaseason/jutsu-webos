import "./setup";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type W = { PalmServiceBridge?: unknown; webkitSpeechRecognition?: unknown };

async function load(webos: boolean) {
  vi.resetModules();
  const w = window as unknown as W;
  if (webos) w.PalmServiceBridge = class {};
  else delete w.PalmServiceBridge;
  delete w.webkitSpeechRecognition;
  return {
    voice: (await import("../../app/src/platform/voice")).voice,
    keys: await import("../../app/src/platform/keys"),
    engine: (await import("../../app/src/focus/engine")).engine,
  };
}

afterEach(() => {
  delete (window as unknown as W).PalmServiceBridge;
  delete (window as unknown as W).webkitSpeechRecognition;
  document.body.innerHTML = "";
});

describe("voice", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
  });

  it("available() = on webOS; desktop only with webkitSpeechRecognition", async () => {
    expect((await load(false)).voice.available()).toBe(false);
    (window as unknown as W).webkitSpeechRecognition = class {};
    const { voice } = await load(false);
    expect(voice.available()).toBe(false); // load() clears it; set after import:
    (window as unknown as W).webkitSpeechRecognition = class {};
    expect(voice.available()).toBe(true);
    expect((await load(true)).voice.available()).toBe(true);
  });

  it("webOS: focuses the real input and reports what the system dictates into it", async () => {
    const { voice } = await load(true);
    const input = document.createElement("input");
    document.body.appendChild(input);
    const texts: string[] = [];
    const states: string[] = [];
    voice.start(
      input,
      (t) => texts.push(t),
      (s) => states.push(s),
    );
    expect(document.activeElement).toBe(input);
    input.value = "хоримия";
    input.dispatchEvent(new Event("input"));
    expect(texts).toEqual(["хоримия"]);
    expect(states[0]).toBe("listening");
    voice.stop();
    expect(document.activeElement).not.toBe(input);
  });

  it("Back closes the system keyboard and returns focus to the mic key", async () => {
    const { voice, keys, engine } = await load(true);
    engine.syncSettle = true;
    const mic = document.createElement("div");
    document.body.appendChild(mic);
    engine.registerNode({
      id: "mic",
      zone: "z",
      el: mic,
      getRect: () => ({ left: 0, top: 0, right: 10, bottom: 10 }),
    });
    const input = document.createElement("input");
    document.body.appendChild(input);
    const states: string[] = [];
    voice.start(
      input,
      () => undefined,
      (s) => states.push(s),
      "mic",
    );
    expect(keys.dispatchKey({ key: "back", repeat: false, event: null })).toBe(true);
    expect(document.activeElement).not.toBe(input);
    expect(engine.current).toBe("mic");
    expect(states).toContain("idle");
    // handler is gone: the next Back is not consumed here
    expect(keys.dispatchKey({ key: "back", repeat: false, event: null })).toBe(false);
  });

  it("no recogniser at all: reports an error state", async () => {
    const { voice } = await load(false);
    const states: string[] = [];
    voice.start(
      null,
      () => undefined,
      (s) => states.push(s),
    );
    expect(states).toEqual(["error"]);
  });
});
