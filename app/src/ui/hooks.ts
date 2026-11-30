import { useEffect, useRef, useState } from "preact/hooks";
import { onKey } from "../platform/keys";
import type { KeyHandler } from "../platform/keys";
import { storage } from "../platform/storage";
import type { Settings } from "../platform/storage";
import { emitRelaunch, nav } from "../nav";

/** Current settings, re-rendering on change. */
export function useSettings(): [Settings, (patch: Partial<Settings>) => void] {
  const [s, setS] = useState<Settings>(storage.getSettings());
  useEffect(() => storage.subscribeSettings(setS), []);
  return [s, (patch) => void storage.setSettings(patch)];
}

/** Register a key handler for the lifetime of the component (latest closure is always used). */
export function useKeys(handler: KeyHandler, phase: "before" | "after" = "after"): void {
  const ref = useRef(handler);
  ref.current = handler;
  useEffect(() => onKey((k) => ref.current(k), phase), [phase]);
}

/** Back handling for a screen/popup: return true when handled, otherwise the app shell goes back. */
export function useBack(handler: () => boolean | void, active = true): void {
  const ref = useRef(handler);
  ref.current = handler;
  useEffect(() => {
    if (!active) return undefined;
    return onKey((k) => (k.key === "back" ? ref.current() : false));
  }, [active]);
}

/** true after `ms` (skeletons appear only after 150 ms of waiting). */
export function useDelayed(ms: number): boolean {
  const [on, setOn] = useState(ms <= 0);
  useEffect(() => {
    if (ms <= 0) return undefined;
    const t = setTimeout(() => setOn(true), ms);
    return () => clearTimeout(t);
  }, [ms]);
  return on;
}

/** Re-render when the screen stack changes. */
export function useNavVersion(): number {
  const [v, setV] = useState(0);
  useEffect(() => nav.subscribe(() => setV((x) => x + 1)), []);
  return v;
}

export interface LifecycleHandlers {
  onHide?: () => void;
  onShow?: () => void;
  onRelaunch?: (params: Record<string, unknown>) => void;
}

/** App hidden/shown (visibilitychange) and webOSRelaunch: the player saves progress on hide. */
export function useLifecycle(h: LifecycleHandlers): void {
  const ref = useRef(h);
  ref.current = h;
  useEffect(() => {
    const vis = () => {
      if (document.hidden) {
        if (ref.current.onHide) ref.current.onHide();
      } else if (ref.current.onShow) ref.current.onShow();
    };
    const rel = (e: Event) => {
      const d = (e as CustomEvent).detail;
      if (ref.current.onRelaunch) ref.current.onRelaunch(d && typeof d === "object" ? d : {});
    };
    document.addEventListener("visibilitychange", vis);
    document.addEventListener("webOSRelaunch", rel);
    return () => {
      document.removeEventListener("visibilitychange", vis);
      document.removeEventListener("webOSRelaunch", rel);
    };
  }, []);
}

export { emitRelaunch };
