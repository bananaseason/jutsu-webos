// Search logic without UI: query normalisation, the hub alias table and the debounced/paged search controller.
import type { CatalogPage, AnimeCard, ErrorCode } from "../../../shared/types";

export const DEBOUNCE_MS = 500;
export const MIN_CHARS = 2;

/**
 * The site's own search misses some franchises that it lists as one hub page (for example «наруто» finds nothing
 * although /naruuto/ exists; checked live 2026-11-30). For these the hub card is put first when the query matches.
 * Keep this table short: only hubs the site search cannot find by their common names.
 * `terms` are normalised (lower case, ё→е, single spaces); a query matches when it is a prefix of a term (≥ 3 chars)
 * or starts with a term.
 */
export const HUB_ALIASES: Array<{ terms: string[]; card: AnimeCard }> = [
  {
    terms: ["наруто", "naruto", "боруто", "boruto", "наруто шиппуден", "naruto shippuden"],
    card: {
      slug: "naruuto",
      title: "Наруто",
      poster: "https://gen.jut.su/templates/school/images/anime_naruto_season-1.jpg",
      info: "Сезоны и фильмы",
    },
  },
  {
    terms: ["ван пис", "one piece", "onepiece", "ванпис"],
    card: {
      slug: "oneepiece",
      title: "Ван Пис",
      poster: "https://gen.jut.su/uploads/animethumbs/anime_onepiece.jpg",
    },
  },
  {
    terms: ["драконий жемчуг", "жемчуг дракона", "dragon ball", "dragonball"],
    card: {
      slug: "dragonball",
      title: "Драгонболл",
      poster: "https://gen.jut.su/uploads/animethumbs/anime_dragonball.jpg",
    },
  },
];

export function normalizeQuery(q: string): string {
  return q.toLowerCase().replace(/ё/g, "е").replace(/\s+/g, " ").replace(/^ | $/g, "");
}

/** the hub cards whose aliases match the query */
export function matchHubs(query: string): AnimeCard[] {
  const q = normalizeQuery(query);
  if (q.length < MIN_CHARS) return [];
  const out: AnimeCard[] = [];
  for (const h of HUB_ALIASES) {
    for (const term of h.terms) {
      if (q.indexOf(term) === 0 || (q.length >= 3 && term.indexOf(q) === 0)) {
        out.push(h.card);
        break;
      }
    }
  }
  return out;
}

/** hub cards first, without repeating a title the site already returned */
export function injectHubs(query: string, items: AnimeCard[]): AnimeCard[] {
  const hubs = matchHubs(query);
  if (hubs.length === 0) return items;
  const slugs: Record<string, boolean> = {};
  for (const h of hubs) slugs[h.slug] = true;
  return hubs.concat(items.filter((c) => !slugs[c.slug]));
}

export interface SearchState {
  query: string;
  items: AnimeCard[];
  page: number;
  hasMore: boolean;
  status: "idle" | "loading" | "ok" | "error";
  loadingMore: boolean;
  error: ErrorCode | null;
  /** the query the shown items belong to */
  shown: string;
}

export const EMPTY_SEARCH: SearchState = {
  query: "",
  items: [],
  page: 0,
  hasMore: false,
  status: "idle",
  loadingMore: false,
  error: null,
  shown: "",
};

export interface SearchOptions {
  fetch: (query: string, page: number) => Promise<CatalogPage>;
  onChange: (s: SearchState) => void;
  initial?: SearchState;
  debounceMs?: number;
}

/** Typing → one debounced request; submit / voice → immediately; paging; stale replies are dropped. */
export class SearchController {
  state: SearchState;
  private seq = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private opts: SearchOptions;
  private disposed = false;

  constructor(opts: SearchOptions) {
    this.opts = opts;
    this.state = opts.initial ? { ...opts.initial } : { ...EMPTY_SEARCH };
    // a reload of a remembered "loading" state would hang: restart it
    if (this.state.status === "loading") this.state = { ...this.state, status: "idle" };
  }

  private set(patch: Partial<SearchState>): void {
    this.state = { ...this.state, ...patch };
    if (!this.disposed) this.opts.onChange(this.state);
  }

  private clearTimer(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
  }

  /** the text changed by typing: search after a pause */
  setQuery(q: string, delayMs?: number): void {
    this.clearTimer();
    this.set({ query: q });
    if (normalizeQuery(q).length < MIN_CHARS) {
      this.seq++;
      this.set({
        items: [],
        page: 0,
        hasMore: false,
        status: "idle",
        error: null,
        shown: "",
        loadingMore: false,
      });
      return;
    }
    this.timer = setTimeout(
      () => {
        this.timer = null;
        void this.run(1);
      },
      delayMs !== undefined
        ? delayMs
        : this.opts.debounceMs === undefined
          ? DEBOUNCE_MS
          : this.opts.debounceMs,
    );
  }

  /** «Найти», Enter, a dictated phrase: search now */
  submit(q?: string): void {
    this.clearTimer();
    if (q !== undefined) this.set({ query: q });
    if (normalizeQuery(this.state.query).length < MIN_CHARS) return;
    void this.run(1);
  }

  loadMore(): void {
    const s = this.state;
    if (s.status !== "ok" || !s.hasMore || s.loadingMore) return;
    void this.run(s.page + 1);
  }

  retry(): void {
    this.submit();
  }

  private async run(page: number): Promise<void> {
    const my = ++this.seq;
    const q = this.state.query.trim();
    if (page === 1) this.set({ status: "loading", error: null, loadingMore: false });
    else this.set({ loadingMore: true });
    try {
      const r = await this.opts.fetch(q, page);
      if (my !== this.seq) return;
      if (page === 1) {
        this.set({
          items: injectHubs(q, r.items),
          page: r.page || 1,
          hasMore: r.hasMore,
          status: "ok",
          shown: q,
        });
      } else {
        const have: Record<string, boolean> = {};
        for (const c of this.state.items) have[c.slug] = true;
        this.set({
          items: this.state.items.concat(r.items.filter((c) => !have[c.slug])),
          page: r.page || page,
          hasMore: r.hasMore,
          loadingMore: false,
        });
      }
    } catch (e) {
      if (my !== this.seq) return;
      const code =
        e && typeof e === "object" && "code" in e
          ? ((e as { code: ErrorCode }).code as ErrorCode)
          : "network";
      if (page === 1) this.set({ status: "error", error: code, items: [], hasMore: false, shown: "" });
      else this.set({ loadingMore: false });
    }
  }

  dispose(): void {
    this.disposed = true;
    this.clearTimer();
    this.seq++;
  }
}
