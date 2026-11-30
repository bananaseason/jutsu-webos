// Pure composition of the Home rows (PRODUCT D1 / D4 / D5, US-3, US-4, US-22).
import type { AnimeCard, Home, NewEpisodeItem, QueueItem } from "../../../shared/types";
import { t } from "../i18n/ru";

export interface HomeRows {
  /** first queue item with progress > 0: the large tile with «Продолжить» and «Все серии» */
  hero: QueueItem | null;
  /** «Продолжить»: the other items with progress > 0, in the site's order */
  continueItems: QueueItem[];
  /** «На очереди»: items at 0 % */
  queueItems: QueueItem[];
  newEpisodes: NewEpisodeItem[];
  recommendations: AnimeCard[];
  /** not signed in (D4): rows of the account are replaced by a sign-in call to action */
  anonymous: boolean;
  /** signed in with an empty queue (US-22): a card pointing to the catalogue */
  emptyQueue: boolean;
}

export function composeHome(home: Home): HomeRows {
  const started: QueueItem[] = [];
  const fresh: QueueItem[] = [];
  if (home.loggedIn) {
    for (const q of home.queue) (q.progressPct > 0 ? started : fresh).push(q);
  }
  return {
    hero: started.length > 0 ? started[0] : null,
    continueItems: started.slice(1),
    queueItems: fresh,
    newEpisodes: home.newEpisodes,
    recommendations: home.recommendations,
    anonymous: !home.loggedIn,
    emptyQueue: home.loggedIn && home.queue.length === 0,
  };
}

/** The cached home is shown only for the same kind of visitor (a signed-out cache never fronts an account). */
export function cacheMatches(cache: Home | null, signedIn: boolean): cache is Home {
  return !!cache && cache.loggedIn === signedIn;
}

/** Unique, stable focus ids for a list: `prefix-slug`, a repeated slug gets `-2`, `-3`, … */
export function uniqueIds(prefix: string, slugs: string[]): string[] {
  const seen: Record<string, number> = {};
  return slugs.map((s) => {
    const n = (seen[s] || 0) + 1;
    seen[s] = n;
    return prefix + "-" + s + (n > 1 ? "-" + n : "");
  });
}

/** Poster of an anime by slug when the site gave no image (same address the parsers use). */
export function posterBySlug(slug: string): string {
  return "https://gen.jut.su/uploads/animethumbs/anime_" + slug + ".jpg";
}

/**
 * The hero line (US-3): «Сезон 1 · Серия 14» (+ «· Осталось 12 мин» when the episode length is known), not the site's
 * label «14 серия (1 сезон)». Without a parsed episode number the site's label stays.
 */
export function heroMeta(q: QueueItem, durationS?: number): string {
  if (!(q.number > 0)) return q.episodeLabel;
  const parts: string[] = [];
  if (typeof q.season === "number" && q.season > 0) parts.push(t("anime.season", { n: q.season }));
  parts.push(t("anime.episode", { e: q.number }));
  if (typeof durationS === "number" && durationS > 0 && q.progressPct > 0 && q.progressPct < 100) {
    const left = Math.max(1, Math.ceil((durationS * (100 - q.progressPct)) / 6000));
    parts.push(t("home.left", { n: left }));
  }
  return parts.join(t("player.subtitle_sep"));
}

/** One stop of the page-order walk of Home (Up/Down moves between these, never past the top bar by accident). */
export interface HomeSlot {
  /** CSS selector of the element that holds the stop's focusables */
  sel: string;
}

/** The slot before / after `i` in page order, or null at the ends. */
export function neighbourSlot(slots: HomeSlot[], i: number, dir: "up" | "down"): HomeSlot | null {
  const j = dir === "up" ? i - 1 : i + 1;
  return j >= 0 && j < slots.length ? slots[j] : null;
}

/** the index of the id nearest to `x` (horizontal centre) among `centres` */
export function nearestByX(centres: number[], x: number): number {
  let best = -1;
  let bd = Infinity;
  centres.forEach((c, i) => {
    const d = Math.abs(c - x);
    if (d < bd) {
      bd = d;
      best = i;
    }
  });
  return best;
}
