// Magic Remote pointer: pointer mode, hover = focus (only on real movement), wheel scrolling.
import { engine } from "../focus/engine";

type ModeListener = (on: boolean) => void;
const listeners: ModeListener[] = [];
let mode = false;
let lastX = -1;
let lastY = -1;

function setMode(on: boolean): void {
  if (on === mode) return;
  mode = on;
  if (typeof document !== "undefined" && document.body) document.body.classList.toggle("pointer-mode", on);
  for (const l of listeners.slice()) l(on);
}

export const pointer = {
  active(): boolean {
    return mode;
  },
  /** arrow keys leave pointer mode (spatial navigation continues from the hovered element) */
  leave(): void {
    setMode(false);
  },
  enter(): void {
    setMode(true);
  },
  onChange(fn: ModeListener): () => void {
    listeners.push(fn);
    return () => {
      const i = listeners.indexOf(fn);
      if (i >= 0) listeners.splice(i, 1);
    };
  },
};

export function installPointer(doc: Document = document): () => void {
  const onCursor = (e: Event) => {
    const d = (e as CustomEvent).detail as { visibility?: boolean } | undefined;
    setMode(!!(d && d.visibility));
  };
  const onMove = (e: MouseEvent) => {
    // content moving under a still cursor produces mouse events with the same coordinates: ignore them
    if (e.clientX === lastX && e.clientY === lastY) return;
    lastX = e.clientX;
    lastY = e.clientY;
    setMode(true);
    const t = e.target as HTMLElement | null;
    const hit = t && t.closest ? (t.closest("[data-fid]") as HTMLElement | null) : null;
    if (hit) engine.focus(hit.getAttribute("data-fid") as string, { pointer: true });
  };
  const onWheel = (e: WheelEvent) => {
    if (engine.wheel(e.target as Element, e.deltaY)) e.preventDefault();
  };
  doc.addEventListener("cursorStateChange", onCursor);
  doc.addEventListener("mousemove", onMove);
  doc.addEventListener("wheel", onWheel, { passive: false } as AddEventListenerOptions);
  return () => {
    doc.removeEventListener("cursorStateChange", onCursor);
    doc.removeEventListener("mousemove", onMove);
    doc.removeEventListener("wheel", onWheel);
  };
}
