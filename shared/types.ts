// Data contract between the JS service (site engine, runs in Node 8 on the TV) and the web app (UI, Chromium 53).
// Everything here is plain JSON: it crosses the Luna bus (webOS) or the dev server's HTTP bridge (desktop).

/** One cookie of the jut.su session, as the service stores it. The app keeps the jar in localStorage and passes it
 * back on every call; the service is stateless between calls (except a short in-memory cache). */
export interface Cookie {
  name: string;
  value: string;
  domain: string; // ".jut.su" / "jut.su"
  path: string;
  expires?: number; // unix seconds; absent = session cookie
}

export interface Session {
  cookies: Cookie[];
  /** login name only for display ("da***" masking is the UI's job); never the password */
  login?: string;
}

/** Common params of every service call. */
export interface CallBase {
  session?: Session;
  /** User-Agent for jut.su page fetches. Video URLs are signed for the UA that fetched the episode page, so for
   * `episode` this MUST be the UA of whatever will fetch the video (see docs/ARCHITECTURE.md "Video"). */
  ua?: string;
}

/** Every reply carries the (possibly updated) session; the app saves it. */
export interface Reply<T> {
  ok: true;
  data: T;
  session?: Session;
}

export type ErrorCode =
  | "login_required" // anonymous session where an account is needed (dle_login_hash empty)
  | "auth_failed" // wrong login / password
  | "gated" // Jutsu+ needed (pixel.png sources / tab_need_plus)
  | "not_found" // 404
  | "cloudflare" // challenge page
  | "network" // DNS / TLS / timeout / 5xx after retries
  | "parse" // the page changed
  | "bad_request"
  | "internal";

export interface ErrorReply {
  ok: false;
  code: ErrorCode;
  message: string; // English, for logs; the UI maps `code` to Russian text
  session?: Session;
}

// --- site objects ---------------------------------------------------------------------------------------------

export interface AnimeCard {
  slug: string; // "oneepiece"
  title: string; // «Ван Пис»
  poster: string; // absolute URL
  /** "1 сезон, 1180 серий" etc. as the site writes it */
  info?: string;
  year?: number;
  ongoing?: boolean;
  /** in the user's «Мои аниме» list (logged-in catalogue blocks) */
  inMyList?: boolean;
}

export interface QueueItem {
  slug: string;
  title: string;
  episodePath: string; // "oneepiece/season-1/episode-5.html" (relative, no leading slash)
  episodeLabel: string; // «5 серия (1 сезон)»
  poster: string;
  progressPct: number; // 0..100, share already watched
  season?: number;
  number: number;
  pviewId?: string;
  category?: string;
}

export interface NewEpisodeItem {
  slug: string;
  title: string;
  label: string; // «1181 серия»
  episodePath: string;
  preview?: string;
}

export interface Home {
  loggedIn: boolean;
  /** «На очереди»: the site's own continue-watching list, in the site's order */
  queue: QueueItem[];
  newEpisodes: NewEpisodeItem[];
  recommendations: AnimeCard[];
}

export interface EpisodeRef {
  path: string; // "shingekii-no-kyojin/season-2/episode-3.html"
  number: number;
  season?: number;
  kind: "episode" | "film";
  label: string; // button text: «3 серия»
  watched: boolean; // finished: this_anime_was_watched without a progress bar
  /** started, not finished: the share watched (the button's a_dur_line) */
  progressPct?: number;
  filler?: boolean;
}

export interface SeasonGroup {
  /** «1 сезон», «Фильмы», an arc title… */
  title: string;
  season?: number;
  episodes: EpisodeRef[];
}

export interface AnimeDetails {
  slug: string;
  title: string;
  originalTitle?: string;
  altTitle?: string;
  poster: string;
  description?: string;
  genres: string[];
  years?: string; // «2013, 2017»
  ageRating?: number; // 16
  ongoing: boolean;
  seasons: SeasonGroup[];
}

export interface VideoSource {
  quality: number; // 1080 | 720 | 480 | 360
  url: string; // signed yandexwebcache URL (bound to the UA that fetched the page)
}

export interface EpisodeDetails {
  path: string;
  slug: string;
  animeTitle?: string;
  title?: string; // episode title
  label: string; // «Ван Пис 1 серия»
  number: number;
  season?: number;
  pviewId?: string;
  category?: string;
  durationS?: number;
  /** saved position from the site (episode_logged_start), seconds */
  resumeS?: number;
  introStartS?: number;
  introEndS?: number;
  outroStartS?: number;
  nextPath?: string;
  poster?: string;
  /** highest quality first */
  sources: VideoSource[];
  /** UA the page was fetched with: the video must be fetched with exactly this UA */
  ua: string;
}

export interface FilterOption {
  key: string;
  label: string;
}

export interface CatalogFilters {
  genres: FilterOption[];
  types: FilterOption[];
  years: FilterOption[];
  orders: FilterOption[];
}

export interface CatalogPage {
  items: AnimeCard[];
  page: number;
  hasMore: boolean;
}

// --- artwork (AniList / Kitsu) ---------------------------------------------------------------------------------

/** One anime to find art for (the `artwork` method). `title` is the Russian title the site shows. */
export interface ArtworkQuery {
  slug: string;
  title: string;
  /** «Оригинальное название» (romaji), known on the anime page only */
  originalTitle?: string;
  /** release years of the site's listing; the matcher checks the entry against them (± 1) */
  years?: number[];
  /** episodes the site lists (all seasons); a wildly different count lowers the score */
  episodes?: number;
}

export interface ArtworkInfo {
  /** portrait poster (AniList coverImage.extraLarge / Kitsu posterImage) */
  cover?: string;
  /** wide header image (AniList bannerImage; Kitsu's cover image when AniList has none) */
  banner?: string;
  /** dominant colour of the cover, "#rrggbb" (AniList) */
  color?: string;
  source: "anilist" | "kitsu";
}
