// Quality choice (PRODUCT §3.6). Pure.
import type { VideoSource } from "../../../shared/types";

export type QualityPref = "auto" | number;

function sortedDesc(sources: VideoSource[]): VideoSource[] {
  return sources.slice().sort((a, b) => b.quality - a.quality);
}

/**
 * "auto" = 1080 if offered, else the highest. A number = that quality, else the next lower, else (nothing that
 * low) the lowest available. `undefined` when there are no sources.
 */
export function pickSource(sources: VideoSource[], preferred: QualityPref): VideoSource | undefined {
  if (sources.length === 0) return undefined;
  const desc = sortedDesc(sources);
  if (preferred === "auto") {
    for (const s of desc) if (s.quality === 1080) return s;
    return desc[0];
  }
  for (const s of desc) if (s.quality <= preferred) return s;
  return desc[desc.length - 1];
}

/** The best source below `current` (fallback after a media error); `undefined` when `current` is the lowest. */
export function nextLower(sources: VideoSource[], current: number): VideoSource | undefined {
  for (const s of sortedDesc(sources)) if (s.quality < current) return s;
  return undefined;
}
