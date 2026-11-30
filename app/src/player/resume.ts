// Resume point and the end threshold (PRODUCT §3.6, §5.5, §5.7). Pure.

/** Positions at or below this are never worth resuming (PRODUCT §5.7: resume only when 30 s < P). */
export const RESUME_MIN_S = 30;
/** The resume point is this far before the saved position. */
export const RESUME_REWIND_S = 5;

function num(x: number | undefined): x is number {
  return typeof x === "number" && isFinite(x);
}

/**
 * The position (seconds) from which an episode counts as ended (PRODUCT §5.5): the first of the outro start
 * and `D - clamp(3 % of D, 10, 90)`. `Infinity` when neither is known (only the `ended` event ends it).
 */
export function endThresholdS(durationS?: number, outroStartS?: number): number {
  let t = Infinity;
  if (num(outroStartS) && outroStartS >= 0) t = outroStartS;
  if (num(durationS) && durationS > 0) {
    const margin = Math.min(90, Math.max(10, 0.03 * durationS));
    const byDuration = durationS - margin;
    if (byDuration > 0 && byDuration < t) t = byDuration;
  }
  return t;
}

/**
 * Where to start playing. `resumeS` is `episode_logged_start`. An episode with an end mark starts from 0
 * («Пересмотреть»); otherwise it resumes at `resumeS - 5` when `30 < resumeS < end threshold`, else 0.
 */
export function resumePoint(
  ep: { resumeS?: number; durationS?: number; outroStartS?: number },
  endMarkedBefore?: boolean,
): number {
  if (endMarkedBefore) return 0;
  const r = ep.resumeS;
  if (!num(r)) return 0;
  if (r > RESUME_MIN_S && r < endThresholdS(ep.durationS, ep.outroStartS)) return r - RESUME_REWIND_S;
  return 0;
}
