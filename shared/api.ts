// Service methods (Luna: luna://<SERVICE_ID>/<method>; dev: POST /api/<method>). Params extend CallBase.
import type {
  AnimeDetails,
  ArtworkInfo,
  ArtworkQuery,
  CallBase,
  CatalogFilters,
  CatalogPage,
  EpisodeDetails,
  Home,
  Session,
} from "./types";

export const APP_ID = "com.github.kleinpimmel.jutsu";
export const SERVICE_ID = "com.github.kleinpimmel.jutsu.service";

export interface Methods {
  /** version and environment (node version, CA store ok); not "info": webos-service reserves /info and /quit */
  about: { params: CallBase; result: { version: string; node: string } };
  /** DLE form login; result session carries the new cookies. Error code auth_failed on wrong credentials. */
  login: { params: CallBase & { login: string; password: string }; result: { login: string } };
  /** drops nothing on the site; the app just forgets the session. Kept for symmetry/logging. */
  logout: { params: CallBase; result: Record<string, never> };
  home: { params: CallBase; result: Home };
  search: { params: CallBase & { query: string; page?: number }; result: CatalogPage };
  filters: { params: CallBase; result: CatalogFilters };
  catalog: {
    params: CallBase & { genres?: string[]; years?: string[]; order?: string; page?: number };
    result: CatalogPage;
  };
  anime: { params: CallBase & { slug: string }; result: AnimeDetails };
  /** fetched with params.ua (required); login_required / gated errors as in types.ErrorCode */
  episode: { params: CallBase & { path: string }; result: EpisodeDetails };
  /** periodic save, exactly like the site player (see docs/ARCHITECTURE.md "Progress") */
  progress: {
    params: CallBase & {
      path: string;
      pviewId: string;
      category: string;
      positionS: number;
      durationS?: number;
      /** true once the end mark was sent for this episode in this playback */
      endMarked: boolean;
    };
    result: { sent: boolean; reply: string };
  };
  /** the end mark (previously_viewed.php mark_as_restart=yes) */
  markEnded: {
    params: CallBase & { path: string; pviewId: string; category: string; durationS?: number };
    result: { reply: string };
  };
  /**
   * Posters and banners from AniList (Kitsu as a fallback) matched to jut.su anime. `art[slug]`: the art, `null` =
   * no confident match (the caller keeps the site thumbnail and retries in a week), absent = could not be decided now
   * (rate limit, network, deadline: retry soon). At most 30 items; needs no session.
   */
  artwork: {
    params: CallBase & { items: ArtworkQuery[] };
    result: { art: { [slug: string]: ArtworkInfo | null } };
  };
  /**
   * local HTTP proxy for the video (fallback when the player's UA cannot be matched; see ARCHITECTURE.md) or, for an
   * image URL of the artwork hosts, for the image (the TV's old certificate store may refuse them)
   */
  proxyUrl: { params: CallBase & { url: string }; result: { url: string } };
  /** phone pairing (docs/PRODUCT.md §3.1a): starts the LAN page server (or reuses it) and a one-time code; `renew` mints a new code */
  pairStart: {
    params: CallBase & { renew?: boolean };
    result: { url: string; code: string; expiresAt: number };
  };
  /** the credentials typed on the phone, handed over exactly once (state "received"); "expired" also after the hand-over */
  pairPoll: {
    params: CallBase & { code: string };
    result: { state: "waiting" | "received" | "expired"; login?: string; password?: string };
  };
  /** tells the phone page how the TV's sign-in went; a failure opens a fresh code for the phone's retry */
  pairResult: {
    params: CallBase & { code: string; ok: boolean; message?: string };
    result: Record<string, never>;
  };
  /** the sign-in screen is gone: unclaimed codes die, the server closes when nothing is in flight */
  pairStop: { params: CallBase; result: Record<string, never> };
  /** subscribe:true holds the service (and its proxy) alive while the player runs; replies {subscribed, beat} */
  keepAlive: { params: CallBase & { subscribe: true }; result: { subscribed: boolean; beat?: number } };
  /** the player's state for the home network (GET http://<TV>:47801/status, docs/INTEGRATION.md) */
  nowPlaying: { params: CallBase & NowPlayingReport; result: { port: number | null } };
}

export interface NowPlayingReport {
  state: "playing" | "paused" | "buffering" | "stopped";
  path: string;
  slug: string;
  animeTitle: string;
  /** episode title («Ночёвка») */
  title?: string;
  season?: number;
  episode?: number;
  positionS: number;
  durationS: number;
  quality?: number;
}

export type MethodName = keyof Methods;
export type Params<M extends MethodName> = Methods[M]["params"];
export type Result<M extends MethodName> = Methods[M]["result"];
export type { Session };
