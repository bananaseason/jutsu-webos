// Screen stack router state (no screen imports: screens import this, app.tsx renders it).
import { engine } from "./focus/engine";
import type { FocusSnapshot } from "./focus/engine";

export type ScreenName = "login" | "home" | "search" | "catalog" | "anime" | "player" | "settings";

/** Screens shown with the top bar (UX §3); Back from them goes Home. */
export const TAB_SCREENS: ScreenName[] = ["home", "search", "catalog", "settings"];

export type ScreenProps = Record<string, unknown>;

export interface ScreenEntry {
  id: number;
  name: ScreenName;
  props: ScreenProps;
  /** focus state saved when another screen was pushed on top; re-applied when this one is shown again */
  snapshot: FocusSnapshot | null;
}

type Listener = () => void;

let seq = 0;
let stack: ScreenEntry[] = [];
const listeners: Listener[] = [];

function entry(name: ScreenName, props: ScreenProps): ScreenEntry {
  return { id: ++seq, name, props, snapshot: null };
}

function emit(): void {
  for (const l of listeners.slice()) l();
}

export const nav = {
  stack(): ScreenEntry[] {
    return stack;
  },
  current(): ScreenEntry | null {
    return stack.length ? stack[stack.length - 1] : null;
  },
  canGoBack(): boolean {
    return stack.length > 1;
  },
  /** open a screen on top; the current one keeps its focus snapshot */
  push(name: ScreenName, props: ScreenProps = {}): void {
    const cur = nav.current();
    if (cur) cur.snapshot = engine.snapshot();
    stack = stack.concat([entry(name, props)]);
    engine.restore(null);
    engine.resetTouched();
    emit();
  },
  /** swap the top screen */
  replace(name: ScreenName, props: ScreenProps = {}): void {
    stack = stack.slice(0, -1).concat([entry(name, props)]);
    engine.restore(null);
    engine.resetTouched();
    emit();
  },
  /** drop everything and show `name` (sign-in/out, top-bar tabs, relaunch) */
  reset(name: ScreenName, props: ScreenProps = {}): void {
    stack = [entry(name, props)];
    engine.restore(null);
    engine.resetTouched();
    emit();
  },
  /** top-bar destination: Home at the bottom, the tab above it */
  tab(name: ScreenName): void {
    const cur = nav.current();
    if (cur && cur.name === name) return;
    stack = name === "home" ? [entry("home", {})] : [entry("home", {}), entry(name, {})];
    engine.restore(null);
    engine.resetTouched();
    emit();
  },
  /** pop; the screen below is mounted again and gets its focus back */
  back(): boolean {
    if (stack.length < 2) return false;
    stack = stack.slice(0, -1);
    const top = stack[stack.length - 1];
    engine.restore(top.snapshot);
    engine.resetTouched();
    emit();
    return true;
  },
  subscribe(fn: Listener): () => void {
    listeners.push(fn);
    return () => {
      const i = listeners.indexOf(fn);
      if (i >= 0) listeners.splice(i, 1);
    };
  },
};

// webOSRelaunch / launch params (voice search deep links later): screens may listen
type RelaunchListener = (params: Record<string, unknown>) => void;
const relaunchListeners: RelaunchListener[] = [];
export function onRelaunch(fn: RelaunchListener): () => void {
  relaunchListeners.push(fn);
  return () => {
    const i = relaunchListeners.indexOf(fn);
    if (i >= 0) relaunchListeners.splice(i, 1);
  };
}
export function emitRelaunch(params: Record<string, unknown>): void {
  for (const l of relaunchListeners.slice()) l(params);
}

// Yellow key: «Обновить» the current screen. Screens that can refresh subscribe.
type RefreshListener = () => void;
const refreshListeners: RefreshListener[] = [];
export function onRefresh(fn: RefreshListener): () => void {
  refreshListeners.push(fn);
  return () => {
    const i = refreshListeners.indexOf(fn);
    if (i >= 0) refreshListeners.splice(i, 1);
  };
}
export function emitRefresh(): boolean {
  for (const l of refreshListeners.slice()) l();
  return refreshListeners.length > 0;
}
