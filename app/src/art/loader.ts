// Asks the service for the artwork of what is on screen: debounced, batches of ≤ 30, one request at a time, never
// blocks anything (a failure is silent: the site's thumbnail stays), never touches focus.
import type { ArtworkInfo, ArtworkQuery } from "../../../shared/types";
import { call } from "../platform/bridge";
import { artCache } from "./cache";
import type { ArtLookup } from "./cache";

export const BATCH = 30;
export const DEBOUNCE_MS = 300;
/** an anime the service could not decide (rate limit, offline): not asked again for this long */
export const RETRY_MS = 60000;

type Listener = () => void;
const listeners: Listener[] = [];
let queue: ArtworkQuery[] = [];
let queued: { [slug: string]: boolean } = {};
let inflight: { [slug: string]: boolean } = {};
let backoff: { [slug: string]: number } = {};
let retriedWithOriginal: { [slug: string]: boolean } = {};
let timer: ReturnType<typeof setTimeout> | null = null;
let busy = false;

/** re-render hook: called after every batch that changed the cache */
export function subscribeArt(fn: Listener): () => void {
  listeners.push(fn);
  return () => {
    const i = listeners.indexOf(fn);
    if (i >= 0) listeners.splice(i, 1);
  };
}

export function lookupArt(slug: string): ArtLookup {
  return artCache.get(slug);
}

/** Wants the art of an anime: a no-op when cached, queued or in flight. `priority` goes to the front of the queue. */
export function wantArt(q: ArtworkQuery, priority = false): void {
  const slug = q.slug;
  if (!slug || queued[slug] || inflight[slug]) return;
  const state = artCache.get(slug).state;
  // a «no match» from a list card (Russian title only) is tried once more with the anime page's original title
  if (state === "hit" || (state === "none" && (!q.originalTitle || retriedWithOriginal[slug]))) return;
  if (state === "none") retriedWithOriginal[slug] = true;
  if (backoff[slug] && backoff[slug] > Date.now()) return;
  queued[slug] = true;
  if (priority) queue.unshift(q);
  else queue.push(q);
  schedule();
}

function schedule(): void {
  if (timer || busy || !queue.length) return;
  timer = setTimeout(() => {
    timer = null;
    void flush();
  }, DEBOUNCE_MS);
}

async function flush(): Promise<void> {
  if (busy || !queue.length) return;
  busy = true;
  const items = queue.splice(0, BATCH);
  items.forEach((q) => {
    delete queued[q.slug];
    inflight[q.slug] = true;
  });
  try {
    const r = await call("artwork", { items });
    const art = r.art || {};
    let changed = false;
    items.forEach((q) => {
      if (Object.prototype.hasOwnProperty.call(art, q.slug)) {
        artCache.set(q.slug, art[q.slug] as ArtworkInfo | null);
        changed = true;
      } else backoff[q.slug] = Date.now() + RETRY_MS;
    });
    if (changed) listeners.slice().forEach((l) => l());
  } catch {
    items.forEach((q) => (backoff[q.slug] = Date.now() + RETRY_MS));
  } finally {
    items.forEach((q) => delete inflight[q.slug]);
    busy = false;
    schedule();
  }
}

/** tests */
export function resetLoader(): void {
  if (timer) clearTimeout(timer);
  timer = null;
  queue = [];
  queued = {};
  inflight = {};
  backoff = {};
  retriedWithOriginal = {};
  busy = false;
  listeners.length = 0;
}
