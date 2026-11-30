// Pure scroll math for rows (horizontal) and pages/grids (vertical). Scrolling itself is a transform set by the UI.

export interface RowScrollInput {
  /** element left/width in track coordinates (offsetLeft, unaffected by the transform) */
  elLeft: number;
  elWidth: number;
  /** current scroll offset (positive = scrolled right) */
  current: number;
  viewW: number;
  padLeft: number;
  padRight: number;
  /** distance between neighbouring items */
  pitch: number;
  /** track scrollWidth */
  contentW: number;
}

/**
 * Rows keep the focused tile fully inside the padded view. When it is not, the row scrolls so the tile lands on the
 * 2nd position (one tile stays visible before it), clamped to the content.
 */
export function rowScrollTarget(i: RowScrollInput): number {
  const maxX = Math.max(0, i.contentW - i.viewW);
  const left = i.elLeft - i.current;
  const right = left + i.elWidth;
  if (left >= i.padLeft - 1 && right <= i.viewW - i.padRight + 1) return clamp(i.current, 0, maxX);
  return clamp(i.elLeft - (i.padLeft + i.pitch), 0, maxX);
}

export interface PageScrollInput {
  /** element top/bottom in content coordinates */
  elTop: number;
  elBottom: number;
  current: number;
  viewH: number;
  /** distance to keep from the view edges */
  inset: number;
  contentH: number;
  /** "nearest": minimal scroll to show the element; "top": element top goes to `inset` */
  mode: "nearest" | "top";
}

export function pageScrollTarget(i: PageScrollInput): number {
  const maxY = Math.max(0, i.contentH - i.viewH);
  if (i.mode === "top") return clamp(i.elTop - i.inset, 0, maxY);
  const top = i.elTop - i.current;
  const bottom = i.elBottom - i.current;
  let y = i.current;
  if (bottom > i.viewH - i.inset) y = i.elBottom - (i.viewH - i.inset);
  if (top < i.inset || i.elBottom - i.elTop > i.viewH - 2 * i.inset) y = i.elTop - i.inset; // top wins for tall items
  return clamp(y, 0, maxY);
}

export function clamp(x: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, x));
}

/** [first, last] item indexes to render in a lazy row/grid; always includes the focused item. */
export function visibleWindow(opts: {
  total: number;
  firstVisible: number;
  visibleCount: number;
  focused: number;
  before: number;
  after: number;
}): [number, number] {
  const lo = Math.min(opts.firstVisible, opts.focused < 0 ? opts.firstVisible : opts.focused);
  const hi = Math.max(opts.firstVisible + opts.visibleCount - 1, opts.focused);
  return [Math.max(0, lo - opts.before), Math.min(opts.total - 1, hi + opts.after)];
}
