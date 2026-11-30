// Pure geometry for spatial navigation (no DOM). Rects are in viewport pixels.
export type Dir = "up" | "down" | "left" | "right";

export interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface Candidate {
  id: string;
  rect: Rect;
}

/** two items whose tops differ by less than this belong to the same line */
export const LINE_TOL = 12;

/** slack for «wholly below/above» (sub-pixel layout, focus scale) */
export const EDGE_TOL = 4;

export const cx = (r: Rect): number => (r.left + r.right) / 2;
export const cy = (r: Rect): number => (r.top + r.bottom) / 2;
export const isVertical = (d: Dir): boolean => d === "up" || d === "down";

export function toRect(r: { left: number; top: number; right: number; bottom: number }): Rect {
  return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
}

function overlapY(a: Rect, b: Rect): boolean {
  return Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;
}

/** the candidate nearest by x to `anchorX`; ties go to the left one */
export function pickByAnchor(cands: Candidate[], anchorX: number): string | null {
  let best: Candidate | null = null;
  let bestD = Infinity;
  for (const c of cands) {
    const d = Math.abs(cx(c.rect) - anchorX);
    if (d < bestD - 0.5 || (Math.abs(d - bestD) <= 0.5 && best && c.rect.left < best.rect.left)) {
      best = c;
      bestD = d;
    }
  }
  return best ? best.id : null;
}

/** Up/Down: the nearest line in that direction, then the item nearest by x to the anchor. */
export function pickVertical(
  from: Rect,
  cands: Candidate[],
  dir: "up" | "down",
  anchorX: number,
): string | null {
  const down = dir === "down";
  // a candidate is «ahead» only when it lies wholly beyond the source box: tiles of different heights share
  // no line, so comparing centres would send Down/Up sideways within a row
  const ahead = cands.filter((c) =>
    down ? c.rect.top >= from.bottom - EDGE_TOL : c.rect.bottom <= from.top + EDGE_TOL,
  );
  if (ahead.length === 0) return null;
  // line key: top for downward moves (smaller = nearer), bottom for upward moves (larger = nearer)
  let bestKey = down ? Infinity : -Infinity;
  for (const c of ahead) {
    const k = down ? c.rect.top : c.rect.bottom;
    if (down ? k < bestKey : k > bestKey) bestKey = k;
  }
  const line = ahead.filter((c) => Math.abs((down ? c.rect.top : c.rect.bottom) - bestKey) <= LINE_TOL);
  return pickByAnchor(line, anchorX);
}

/**
 * Left/Right: the nearest candidate on that side that overlaps the source vertically.
 * With `fallback`, when nothing overlaps, the best candidate on that side by weighted distance.
 */
export function pickHorizontal(
  from: Rect,
  cands: Candidate[],
  dir: "left" | "right",
  fallback = false,
): string | null {
  const right = dir === "right";
  const side = cands.filter((c) => (right ? cx(c.rect) > cx(from) + 1 : cx(c.rect) < cx(from) - 1));
  const same = side.filter((c) => overlapY(from, c.rect));
  const pool = same.length > 0 ? same : fallback ? side : [];
  let best: Candidate | null = null;
  let bestScore = Infinity;
  for (const c of pool) {
    const dx = right ? c.rect.left - from.right : from.left - c.rect.right;
    const dy = Math.abs(cy(c.rect) - cy(from));
    const score = Math.max(0, dx) + (same.length > 0 ? dy * 0.01 : dy * 3);
    if (score < bestScore) {
      best = c;
      bestScore = score;
    }
  }
  return best ? best.id : null;
}

export function pickDirectional(
  from: Rect,
  cands: Candidate[],
  dir: Dir,
  anchorX: number,
  fallback = false,
): string | null {
  return isVertical(dir)
    ? pickVertical(from, cands, dir as "up" | "down", anchorX)
    : pickHorizontal(from, cands, dir as "left" | "right", fallback);
}

/** nearest by centre distance (initial entry into a zone with no memory) */
export function pickNearest(from: Rect, cands: Candidate[]): string | null {
  let best: string | null = null;
  let bestD = Infinity;
  for (const c of cands) {
    const dx = cx(c.rect) - cx(from);
    const dy = cy(c.rect) - cy(from);
    const d = dx * dx + dy * dy;
    if (d < bestD) {
      bestD = d;
      best = c.id;
    }
  }
  return best;
}
