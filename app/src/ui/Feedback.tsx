import { useEffect, useState } from "preact/hooks";
import { t } from "../i18n/ru";
import { useDelayed } from "./hooks";

// ---- Spinner -------------------------------------------------------------------------------------------------------
export function Spinner(props: { size?: number; class?: string }) {
  const s = (props.size || 64) / 16 + "rem";
  return (
    <svg
      class={"spinner" + (props.class ? " " + props.class : "")}
      viewBox="0 0 50 50"
      width={s}
      height={s}
      aria-label={t("common.loading")}
    >
      <circle
        cx="25"
        cy="25"
        r="20"
        fill="none"
        stroke="currentColor"
        stroke-width="5"
        stroke-linecap="round"
        stroke-dasharray="90 40"
      />
    </svg>
  );
}

// ---- Skeleton ------------------------------------------------------------------------------------------------------
export interface SkeletonProps {
  kind: "poster" | "thumb" | "wide";
  count: number;
  /** wait before showing (default 150 ms: no flash on a fast reply) */
  delay?: number;
  /** wrap in a row (inline flex) – default true */
  class?: string;
}

/** Exact tile shapes with label bars; one pulse on the container. Not focusable. */
export function Skeleton(props: SkeletonProps) {
  const show = useDelayed(props.delay === undefined ? 150 : props.delay);
  if (!show) return <div class={"skeleton skeleton-hidden " + (props.class || "")} />;
  const cells = [];
  for (let i = 0; i < props.count; i++) {
    cells.push(
      <div class={"sk-cell sk-" + props.kind} key={i}>
        <div class="sk-media" />
        <div class="sk-bar sk-bar-1" />
        <div class="sk-bar sk-bar-2" />
      </div>,
    );
  }
  return <div class={"skeleton " + (props.class || "")}>{cells}</div>;
}

// ---- Toast ---------------------------------------------------------------------------------------------------------
type ToastListener = (text: string | null) => void;
const toastListeners: ToastListener[] = [];
let toastTimer: ReturnType<typeof setTimeout> | null = null;

export const toast = {
  show(text: string, ms = 3000): void {
    if (toastTimer) clearTimeout(toastTimer);
    for (const l of toastListeners.slice()) l(text);
    toastTimer = setTimeout(() => toast.hide(), ms);
  },
  hide(): void {
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = null;
    for (const l of toastListeners.slice()) l(null);
  },
};

/** Mount once (the app shell does). */
export function ToastHost() {
  const [text, setText] = useState<string | null>(null);
  useEffect(() => {
    toastListeners.push(setText);
    return () => {
      const i = toastListeners.indexOf(setText);
      if (i >= 0) toastListeners.splice(i, 1);
    };
  }, []);
  return (
    <div class={"toast" + (text ? " is-visible" : "")} role="status">
      {text}
    </div>
  );
}
