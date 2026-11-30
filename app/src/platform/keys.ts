// Remote-control keys: normalised names, one global listener, handlers in two phases around the focus engine.
import { engine } from "../focus/engine";
import { isWebOS } from "./env";
import { pointer } from "./pointer";

export type KeyName =
  | "up"
  | "down"
  | "left"
  | "right"
  | "enter"
  | "back"
  | "play"
  | "pause"
  | "stop"
  | "ff"
  | "rw"
  | "red"
  | "green"
  | "yellow"
  | "blue"
  | "chUp"
  | "chDown"
  | "digit";

export interface KeyInfo {
  key: KeyName;
  /** 0-9 for key "digit" */
  digit?: number;
  repeat: boolean;
  event: KeyboardEvent | null;
}

/** Return true to consume the key. */
export type KeyHandler = (k: KeyInfo) => boolean | void;

const CODES: Record<number, KeyName> = {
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

/** desktop dev conveniences (not on a TV) */
const DEV_CODES: Record<number, KeyName> = {
  27: "back", // Escape
  8: "back", // Backspace
  112: "red", // F1..F4
  113: "green",
  114: "yellow",
  115: "blue",
};

const KEY_NAMES: Record<string, KeyName> = {
  ArrowUp: "up",
  ArrowDown: "down",
  ArrowLeft: "left",
  ArrowRight: "right",
  Enter: "enter",
  GoBack: "back",
  MediaPlay: "play",
  MediaPause: "pause",
  MediaStop: "stop",
  MediaFastForward: "ff",
  MediaRewind: "rw",
  ColorF0Red: "red",
  ColorF1Green: "green",
  ColorF2Yellow: "yellow",
  ColorF3Blue: "blue",
  ChannelUp: "chUp",
  ChannelDown: "chDown",
};

export function normalizeKey(
  e: Pick<KeyboardEvent, "keyCode" | "key" | "repeat">,
  dev = !isWebOS,
): KeyInfo | null {
  const code = e.keyCode;
  if (code >= 48 && code <= 57) return { key: "digit", digit: code - 48, repeat: !!e.repeat, event: null };
  if (code >= 96 && code <= 105) return { key: "digit", digit: code - 96, repeat: !!e.repeat, event: null };
  let name: KeyName | undefined = CODES[code];
  if (!name && dev) name = DEV_CODES[code];
  if (!name && e.key) name = KEY_NAMES[e.key];
  return name ? { key: name, repeat: !!e.repeat, event: null } : null;
}

const before: KeyHandler[] = [];
const after: KeyHandler[] = [];

/**
 * Register a key handler. "before": sees keys ahead of the focus engine (player with the OSD hidden, colour-key
 * shortcuts of the keyboard). "after" (default): sees what the engine did not consume (Back, colour keys, media keys).
 * The most recently registered handler of a phase runs first; `fallback` handlers (the app shell) run last.
 */
export function onKey(
  handler: KeyHandler,
  phase: "before" | "after" = "after",
  fallback = false,
): () => void {
  const list = phase === "before" ? before : after;
  if (fallback) list.unshift(handler);
  else list.push(handler);
  return () => {
    const i = list.lastIndexOf(handler);
    if (i >= 0) list.splice(i, 1);
  };
}

function run(list: KeyHandler[], k: KeyInfo): boolean {
  for (let i = list.length - 1; i >= 0; i--) if (list[i](k)) return true;
  return false;
}

/** The dispatch order: before handlers → focus engine (arrows/Enter) → after handlers. */
export function dispatchKey(k: KeyInfo): boolean {
  if (k.key === "up" || k.key === "down" || k.key === "left" || k.key === "right") pointer.leave();
  if (run(before, k)) return true;
  if (k.key === "up" || k.key === "down" || k.key === "left" || k.key === "right" || k.key === "enter") {
    if (engine.handleKey(k.key, k.repeat)) return true;
  }
  return run(after, k);
}

function isTextTarget(t: EventTarget | null): boolean {
  const el = t as HTMLElement | null;
  return !!el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA");
}

export function installKeys(target: Document = document): () => void {
  const listener = (e: KeyboardEvent) => {
    const k = normalizeKey(e);
    if (!k) return;
    // typing into a real <input> (system keyboard): only Back/Escape are ours, so caret and characters keep working
    if (isTextTarget(e.target) && e.keyCode !== 461 && e.keyCode !== 27) return;
    k.event = e;
    if (dispatchKey(k)) {
      e.preventDefault();
      e.stopPropagation();
    }
  };
  target.addEventListener("keydown", listener, true);
  return () => target.removeEventListener("keydown", listener, true);
}
