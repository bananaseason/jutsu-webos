// Artwork cache in localStorage (`jutsu.art.v1`): slug → art + fetchedAt. A hit is kept 90 days, a null («no
// confident match») is asked again after 7 days; at most ~600 entries, the least recently used are dropped first.
import type { ArtworkInfo } from "../../../shared/types";
import { storage } from "../platform/storage";
import type { ArtStore } from "../platform/storage";

export const HIT_TTL_MS = 90 * 24 * 3600 * 1000;
export const NULL_TTL_MS = 7 * 24 * 3600 * 1000;
export const MAX_ENTRIES = 600;
const SAVE_DELAY_MS = 1500;

export type ArtLookup =
  | { state: "hit"; art: ArtworkInfo }
  /** asked recently, no confident match: show the site's thumbnail, do not ask again yet */
  | { state: "none" }
  /** never asked, or the answer is stale */
  | { state: "unknown" };

export class ArtCache {
  private store: ArtStore | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(private now: () => number = Date.now) {}

  private load(): ArtStore {
    if (!this.store) this.store = storage.getArt() || {};
    return this.store;
  }

  get(slug: string): ArtLookup {
    const e = this.load()[slug];
    if (!e || typeof e.t !== "number") return { state: "unknown" };
    const t = this.now();
    if (e.a) {
      if (t - e.t > HIT_TTL_MS) return { state: "unknown" };
      if (t - e.u > 60000) {
        e.u = t; // touched at most once a minute: it only orders the LRU
        this.scheduleSave();
      }
      return { state: "hit", art: e.a };
    }
    return t - e.t > NULL_TTL_MS ? { state: "unknown" } : { state: "none" };
  }

  set(slug: string, art: ArtworkInfo | null): void {
    const s = this.load();
    const t = this.now();
    s[slug] = { a: art, t, u: t };
    this.evict();
    this.scheduleSave();
  }

  size(): number {
    return Object.keys(this.load()).length;
  }

  /** writes at once (tests, app hide) */
  flush(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (this.store) storage.setArt(this.store);
  }

  /** forget the in-memory copy (tests, sign-out) */
  reset(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.store = null;
  }

  private evict(): void {
    const s = this.load();
    const keys = Object.keys(s);
    if (keys.length <= MAX_ENTRIES) return;
    keys.sort((a, b) => s[a].u - s[b].u);
    for (let i = 0; i < keys.length - MAX_ENTRIES; i++) delete s[keys[i]];
  }

  private scheduleSave(): void {
    if (this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      if (this.store) storage.setArt(this.store);
    }, SAVE_DELAY_MS);
  }
}

export const artCache = new ArtCache();
