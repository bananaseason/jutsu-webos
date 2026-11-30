// Direct → proxy fallback (ARCHITECTURE §5; docs/SPIKES.md S-V). Pure.
import type { VideoSource } from "../../../shared/types";
import type { VideoMode } from "../platform/storage";
import { nextLower, pickSource } from "./quality";
import type { QualityPref } from "./quality";

export type Transport = "direct" | "proxy";

export interface Attempt {
  transport: Transport;
  source: VideoSource;
}

/** The first thing to try: `direct` for «Авто» and «Напрямую», `proxy` for «Через прокси». */
export function firstAttempt(mode: VideoMode, sources: VideoSource[], pref: QualityPref): Attempt | null {
  const source = pickSource(sources, pref);
  if (!source) return null;
  return { transport: mode === "proxy" ? "proxy" : "direct", source };
}

/**
 * What follows a media error BEFORE the first frame:
 *  - «Авто» on a direct stream → the same source through the proxy;
 *  - otherwise (the proxy failed too, or the mode is fixed) → the next lower quality, once, on the same transport;
 *  - nothing left → null (the video error state).
 */
export function afterEarlyError(
  cur: Attempt,
  mode: VideoMode,
  sources: VideoSource[],
  lowerTried: boolean,
): { attempt: Attempt; lowered: boolean } | null {
  if (mode === "auto" && cur.transport === "direct") {
    return { attempt: { transport: "proxy", source: cur.source }, lowered: false };
  }
  if (lowerTried) return null;
  const lower = nextLower(sources, cur.source.quality);
  if (!lower) return null;
  return { attempt: { transport: cur.transport, source: lower }, lowered: true };
}
