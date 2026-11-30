// AniList GraphQL (batched with aliases) and Kitsu JSON:API clients: rate limit, 429 / 5xx retries, parsing into
// Candidates. Node 0.12 compatible (net/http.ts request(), no URL class). Everything time- or network-related is
// injectable for tests.
import { bufferFrom } from "../net/compat";
import { request as realRequest } from "../net/http";
import type { RequestOptions, Response } from "../net/http";
import { normalize } from "./match";
import type { Candidate } from "./match";

export const ANILIST_URL = "https://graphql.anilist.co";
export const KITSU_URL = "https://kitsu.io/api/edge/anime";
export const PER_PAGE = 8;
/** searches per GraphQL request (aliases) */
export const BATCH_SIZE = 10;
export const PER_MINUTE = 28; // AniList's limit is 30 (degraded); stay under
export const DEFAULT_RETRY_AFTER_S = 60;
export const USER_AGENT = "jutsu-webos (https://github.com/kleinpimmel/jutsu-webos)";

export class ProviderError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ProviderError";
    Object.setPrototypeOf(this, ProviderError.prototype);
  }
}

export interface Clock {
  now(): number;
  sleep(ms: number): Promise<void>;
}

export const realClock: Clock = {
  now: () => Date.now(),
  sleep: (ms) => new Promise<void>((resolve) => setTimeout(resolve, ms)),
};

/** at most `perMinute` requests in any 60 s window; `blockFor` honours a Retry-After */
export class RateLimiter {
  private stamps: number[] = [];
  private blockedUntil = 0;
  constructor(
    private perMinute: number = PER_MINUTE,
    private clock: Clock = realClock,
  ) {}

  blockFor(ms: number): void {
    this.blockedUntil = Math.max(this.blockedUntil, this.clock.now() + ms);
  }

  /** resolves when a request may go out; rejects at once when that would be after `deadline` */
  async wait(deadline: number): Promise<void> {
    for (;;) {
      const t = this.clock.now();
      this.stamps = this.stamps.filter((s) => t - s < 60000);
      let at = Math.max(t, this.blockedUntil);
      if (this.stamps.length >= this.perMinute) at = Math.max(at, this.stamps[0] + 60000);
      if (at <= t) {
        this.stamps.push(t);
        return;
      }
      if (at > deadline) throw new ProviderError("rate limited: next slot after the deadline");
      await this.clock.sleep(at - t);
    }
  }
}

// --- AniList -------------------------------------------------------------------------------------------------------

const MEDIA_FIELDS =
  "id format episodes seasonYear title { romaji english native } synonyms coverImage { extraLarge large color } bannerImage";

/** one request answering `n` searches: `q0: Page(...) { media(search: $s0, type: ANIME) { … } } q1: …` */
export function buildBatchQuery(n: number): string {
  const vars: string[] = [];
  const parts: string[] = [];
  for (let i = 0; i < n; i++) {
    vars.push("$s" + i + ": String");
    parts.push(
      "q" +
        i +
        ": Page(page: 1, perPage: " +
        PER_PAGE +
        ") { media(search: $s" +
        i +
        ", type: ANIME) { " +
        MEDIA_FIELDS +
        " } }",
    );
  }
  return "query (" + vars.join(", ") + ") { " + parts.join(" ") + " }";
}

interface AniMedia {
  id?: number;
  format?: string | null;
  episodes?: number | null;
  seasonYear?: number | null;
  title?: { romaji?: string | null; english?: string | null; native?: string | null } | null;
  synonyms?: string[] | null;
  coverImage?: { extraLarge?: string | null; large?: string | null; color?: string | null } | null;
  bannerImage?: string | null;
}

export function parseAniList(media: AniMedia[] | null | undefined): Candidate[] {
  return (media || []).map((m, rank) => {
    const title = m.title || {};
    const official = [title.romaji, title.english, title.native].filter((x): x is string => !!x);
    const synonyms = (m.synonyms || []).filter((x) => !!x);
    const cover = m.coverImage || {};
    const c: Candidate = {
      source: "anilist",
      id: String(m.id === undefined ? "" : m.id),
      titles: official.concat(synonyms),
      synonyms,
      rank,
    };
    const img = cover.extraLarge || cover.large;
    if (img) c.cover = img;
    if (m.bannerImage) c.banner = m.bannerImage;
    if (cover.color) c.color = cover.color;
    if (m.seasonYear) c.year = m.seasonYear;
    if (m.episodes) c.episodes = m.episodes;
    if (m.format) c.format = m.format;
    return c;
  });
}

export function retryAfterMs(h: string | string[] | undefined): number {
  const raw = Array.isArray(h) ? h[0] : h;
  const n = raw === undefined ? NaN : parseFloat(raw);
  return Math.max(0, (isNaN(n) ? DEFAULT_RETRY_AFTER_S : n) * 1000);
}

type Requester = (opts: RequestOptions) => Promise<Response>;

export interface ClientDeps {
  request?: Requester;
  clock?: Clock;
  perMinute?: number;
  /** attempts per HTTP request (429 / 5xx / network blips), default 3 */
  attempts?: number;
}

abstract class BaseClient {
  protected req: Requester;
  protected clock: Clock;
  protected limiter: RateLimiter;
  protected attempts: number;
  /** requests actually sent (tests, logs) */
  sent = 0;
  constructor(deps: ClientDeps) {
    this.req = deps.request || realRequest;
    this.clock = deps.clock || realClock;
    this.limiter = new RateLimiter(deps.perMinute || PER_MINUTE, this.clock);
    this.attempts = deps.attempts || 3;
  }

  /** one HTTP exchange with the rate limiter, Retry-After on 429, a short backoff on 5xx / network errors */
  protected async exchange(opts: RequestOptions, deadline: number, name: string): Promise<unknown> {
    let last = "no response";
    for (let attempt = 1; attempt <= this.attempts; attempt++) {
      await this.limiter.wait(deadline);
      this.sent++;
      let res: Response | null = null;
      try {
        res = await this.req(opts);
      } catch (e) {
        last = name + ": " + ((e as Error).message || String(e));
      }
      if (res) {
        if (res.status === 429) {
          const ms = retryAfterMs(res.headers["retry-after"]);
          this.limiter.blockFor(ms);
          last = name + ": rate limited (retry after " + Math.round(ms / 1000) + " s)";
          if (this.clock.now() + ms > deadline) throw new ProviderError(last);
          continue; // the limiter sleeps until the block ends
        }
        if (res.status >= 500) last = name + ": status " + res.status;
        else if (res.status >= 400) throw new ProviderError(name + ": status " + res.status);
        else {
          try {
            return JSON.parse(res.body.toString("utf8"));
          } catch {
            throw new ProviderError(name + ": invalid JSON (status " + res.status + ")");
          }
        }
      }
      if (attempt < this.attempts) {
        const pause = 500 * attempt;
        if (this.clock.now() + pause > deadline) break;
        await this.clock.sleep(pause);
      }
    }
    throw new ProviderError(last);
  }
}

export class AniListClient extends BaseClient {
  /** the candidates of each query, in order; one GraphQL request */
  async searchBatch(queriesIn: string[], deadline: number): Promise<Candidate[][]> {
    const variables: { [k: string]: string } = {};
    queriesIn.forEach((q, i) => (variables["s" + i] = q));
    const body = JSON.stringify({ query: buildBatchQuery(queriesIn.length), variables });
    const json = (await this.exchange(
      {
        method: "POST",
        url: ANILIST_URL,
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
          "User-Agent": USER_AGENT,
        },
        body: bufferFrom(body, "utf8"),
        timeoutMs: 15000,
      },
      deadline,
      "anilist",
    )) as {
      data?: { [k: string]: { media?: AniMedia[] } | null } | null;
      errors?: Array<{ message?: string }>;
    };
    if (!json || !json.data) {
      const msg = json && json.errors && json.errors[0] && json.errors[0].message;
      throw new ProviderError("anilist: " + (msg || "no data"));
    }
    const data = json.data;
    return queriesIn.map((_q, i) => parseAniList((data["q" + i] || { media: [] }).media));
  }
}

// --- Kitsu ---------------------------------------------------------------------------------------------------------

interface KitsuItem {
  id?: string;
  attributes?: {
    canonicalTitle?: string | null;
    titles?: { [k: string]: string | null } | null;
    abbreviatedTitles?: string[] | null;
    posterImage?: { original?: string | null; large?: string | null } | null;
    coverImage?: { original?: string | null; large?: string | null } | null;
    startDate?: string | null;
    episodeCount?: number | null;
    subtype?: string | null;
  };
}

export function parseKitsu(data: { data?: KitsuItem[] } | null | undefined): Candidate[] {
  return ((data && data.data) || []).map((item, rank) => {
    const a = item.attributes || {};
    const titles: Array<string | null | undefined> = [a.canonicalTitle];
    const map = a.titles || {};
    Object.keys(map).forEach((k) => titles.push(map[k]));
    (a.abbreviatedTitles || []).forEach((t) => titles.push(t));
    const poster = a.posterImage || {};
    const banner = a.coverImage || {}; // Kitsu's "cover" is the wide header image
    const start = String(a.startDate || "");
    const c: Candidate = {
      source: "kitsu",
      id: String(item.id === undefined ? "" : item.id),
      titles: titles.filter((x): x is string => !!x),
      synonyms: [],
      rank,
    };
    const cover = poster.original || poster.large;
    const wide = banner.original || banner.large;
    if (cover) c.cover = cover;
    if (wide) c.banner = wide;
    if (/^\d{4}/.test(start)) c.year = parseInt(start.slice(0, 4), 10);
    if (a.episodeCount) c.episodes = a.episodeCount;
    if (a.subtype) c.format = a.subtype.toUpperCase();
    return c;
  });
}

export class KitsuClient extends BaseClient {
  async search(query: string, deadline: number): Promise<Candidate[]> {
    const url = KITSU_URL + "?filter%5Btext%5D=" + encodeURIComponent(query) + "&page%5Blimit%5D=" + PER_PAGE;
    const json = await this.exchange(
      {
        method: "GET",
        url,
        headers: { Accept: "application/vnd.api+json", "User-Agent": USER_AGENT },
        timeoutMs: 15000,
      },
      deadline,
      "kitsu",
    );
    return parseKitsu(json as { data?: KitsuItem[] });
  }
}

// --- batching ------------------------------------------------------------------------------------------------------

interface Pending {
  query: string;
  waiters: Array<{ resolve: (c: Candidate[]) => void; reject: (e: Error) => void }>;
}

/**
 * Collects the searches that different anime ask for within a few milliseconds and sends them as ≤ BATCH_SIZE per
 * GraphQL request. The same query asked twice is sent once. One batcher per `artwork` call (it carries the deadline);
 * the rate limiter is the client's, shared by the whole process.
 */
export class SearchBatcher {
  private pending: { [key: string]: Pending } = {};
  private order: string[] = [];
  private timer: ReturnType<typeof setTimeout> | null = null;
  private running = false;
  /** requests this batcher sent (tests, logs) */
  requests = 0;
  constructor(
    private client: Pick<AniListClient, "searchBatch">,
    private deadline: number,
    private windowMs: number = 10,
  ) {}

  search(query: string): Promise<Candidate[]> {
    const key = normalize(query) || query;
    return new Promise<Candidate[]>((resolve, reject) => {
      let p = this.pending[key];
      if (!p) {
        p = this.pending[key] = { query, waiters: [] };
        this.order.push(key);
      }
      p.waiters.push({ resolve, reject });
      this.schedule();
    });
  }

  private schedule(): void {
    if (this.timer || this.running) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.pump();
    }, this.windowMs);
  }

  private async pump(): Promise<void> {
    this.running = true;
    try {
      while (this.order.length) {
        const keys = this.order.splice(0, BATCH_SIZE);
        const batch = keys.map((k) => this.pending[k]);
        keys.forEach((k) => delete this.pending[k]);
        this.requests++;
        try {
          const results = await this.client.searchBatch(
            batch.map((b) => b.query),
            this.deadline,
          );
          batch.forEach((b, i) => b.waiters.forEach((w) => w.resolve(results[i] || [])));
        } catch (e) {
          batch.forEach((b) => b.waiters.forEach((w) => w.reject(e as Error)));
        }
      }
    } finally {
      this.running = false;
      if (this.order.length) this.schedule();
    }
  }
}
