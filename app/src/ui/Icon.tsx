// Inline SVG icon set (24×24 grid, stroke icons; `fill` ones marked). No external assets.
export type IconName =
  | "play"
  | "pause"
  | "back"
  | "next"
  | "prev"
  | "skip"
  | "search"
  | "mic"
  | "settings"
  | "check"
  | "quality"
  | "catalog"
  | "lock"
  | "key"
  | "cloud-off"
  | "hourglass"
  | "alert"
  | "play-off"
  | "eye"
  | "eye-off"
  | "close"
  | "chev-left"
  | "chev-right"
  | "backspace"
  | "user"
  | "home"
  | "replay10"
  | "forward10";

const P: Record<IconName, { d: string; fill?: boolean }> = {
  play: { d: "M7 4.5v15l12.5-7.5z", fill: true },
  pause: { d: "M7 4.5h3.5v15H7zM13.5 4.5H17v15h-3.5z", fill: true },
  back: { d: "M15 5l-7 7 7 7" },
  next: { d: "M5 5l9 7-9 7zM18 5v14", fill: false },
  prev: { d: "M19 5l-9 7 9 7zM6 5v14" },
  skip: { d: "M4 5l8 7-8 7zM12 5l8 7-8 7z" },
  search: { d: "M10.5 3.5a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM16 16l5 5" },
  mic: { d: "M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM6 11a6 6 0 0 0 12 0M12 17v4M9 21h6" },
  settings: {
    d: "M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM19.4 13a7.6 7.6 0 0 0 0-2l2-1.5-2-3.5-2.4 1a7.6 7.6 0 0 0-1.7-1L15 3.5h-4L10.7 6a7.6 7.6 0 0 0-1.7 1l-2.4-1-2 3.5 2 1.5a7.6 7.6 0 0 0 0 2l-2 1.5 2 3.5 2.4-1a7.6 7.6 0 0 0 1.7 1l.3 2.5h4l.3-2.5a7.6 7.6 0 0 0 1.7-1l2.4 1 2-3.5z",
  },
  check: { d: "M4.5 12.5l5 5 10-11" },
  quality: { d: "M4 7h10M18 7h2M4 17h2M10 17h10M14 4v6M6 14v6" },
  catalog: { d: "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z" },
  lock: { d: "M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3" },
  key: { d: "M8 14a4 4 0 1 1 3.5-6H21v3h-2v2h-3v-2h-4.5A4 4 0 0 1 8 14z" },
  "cloud-off": {
    d: "M3 3l18 18M7 17a4 4 0 0 1-.5-8A6 6 0 0 1 11 5.5M17.5 17H8M18 12.2A4.5 4.5 0 0 1 17.5 17",
  },
  hourglass: { d: "M6 3h12M6 21h12M7 3c0 5 5 6 5 9s-5 4-5 9M17 3c0 5-5 6-5 9s5 4 5 9" },
  alert: { d: "M12 3L2 20h20zM12 10v5M12 17.5v.5" },
  "play-off": { d: "M3 3l18 18M8 5l-1 .5v13L17 12M19 14.5L19.5 12 11 6.8" },
  eye: { d: "M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z" },
  "eye-off": {
    d: "M3 3l18 18M10 5.2A9.6 9.6 0 0 1 12 5c6 0 10 7 10 7a17 17 0 0 1-3.2 3.9M6.3 6.8A16.6 16.6 0 0 0 2 12s4 7 10 7a9 9 0 0 0 4-1",
  },
  close: { d: "M5 5l14 14M19 5L5 19" },
  "chev-left": { d: "M15 5l-7 7 7 7" },
  "chev-right": { d: "M9 5l7 7-7 7" },
  backspace: { d: "M9 5h11v14H9l-6-7zM12.5 9.5l5 5M17.5 9.5l-5 5" },
  user: { d: "M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM4 21a8 8 0 0 1 16 0" },
  home: { d: "M3 11l9-7 9 7M5.5 9.5V20h13V9.5" },
  replay10: { d: "M5 12a7 7 0 1 0 2.2-5.1L4 9.5M4 4v5.5h5.5" },
  forward10: { d: "M19 12a7 7 0 1 1-2.2-5.1L20 9.5M20 4v5.5h-5.5" },
};

export function Icon(props: { name: IconName; size?: number; class?: string }) {
  const p = P[props.name];
  const size = (props.size || 48) / 16 + "rem";
  return (
    <svg
      class={"icon" + (props.class ? " " + props.class : "")}
      viewBox="0 0 24 24"
      width={size}
      height={size}
      aria-hidden="true"
      fill={p.fill ? "currentColor" : "none"}
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
    >
      <path d={p.d} />
    </svg>
  );
}
