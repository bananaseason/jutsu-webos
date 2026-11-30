import { matchAll } from "../../../shared/util";
import type { EpisodeDetails, VideoSource } from "../../../shared/types";
import { GatedError, LoginRequiredError, SiteParseError } from "./errors";
import { parseLoginState } from "./parse-login";
import {
  GATED_MARK,
  RE_ATTR,
  RE_EPISODE_ANIME_NAME,
  RE_EPISODE_H1,
  RE_EPISODE_LOGGED_START,
  RE_EPISODE_PATH,
  RE_EPISODE_POSTER,
  RE_EPISODE_TITLE,
  RE_META_DURATION,
  RE_NEXT_EPISODE,
  RE_PVIEW_ANIME,
  RE_PVIEW_BLOB,
  RE_PVIEW_CATEGORY,
  RE_PVIEW_EPISODE,
  RE_PVIEW_ID,
  RE_PVIEW_SEASON,
  RE_SOURCE_TAG,
  RE_VIDEO_DURATION,
  RE_VIDEO_INTRO_END,
  RE_VIDEO_INTRO_START,
  RE_VIDEO_OUTRO_START,
  RE_WAP_PLAYER,
  isPlaceholderSource,
  parseIsoDuration,
} from "./regex";
import { base64DecodeUtf8, clean, decodeEntities } from "./text";

export type EpisodeMeta = Omit<EpisodeDetails, "ua">;

/** The episode page hides pview_category & co in `eval(Base64.decode("…"))`; returns the decoded script ("" if none).
 * A page carries several blobs (player settings, achievements); the one with the pview globals is meant. */
export function decodePviewBlob(html: string): string {
  for (const m of matchAll(RE_PVIEW_BLOB, html)) {
    const text = base64DecodeUtf8(m[1]);
    if (text !== null && text.indexOf("pview_") >= 0) return text;
  }
  return "";
}

/** `<source>` tags of the video.js player, falling back to the `data-player-*` attributes; highest quality first.
 * Placeholder (pixel.png) sources are included: filter with isPlaceholderSource. */
export function parseSources(html: string): VideoSource[] {
  const byQuality: { [q: number]: VideoSource } = {};
  const add = (quality: number, url: string): void => {
    if (byQuality[quality] === undefined) byQuality[quality] = { quality, url: decodeEntities(url) };
  };
  for (const tag of matchAll(RE_SOURCE_TAG, html)) {
    const attrs: { [name: string]: string } = {};
    for (const a of matchAll(RE_ATTR, tag[1])) if (attrs[a[1]] === undefined) attrs[a[1]] = a[2];
    const res = attrs.res || (attrs.label || "").replace(/p+$/, "");
    if (!attrs.src || !/^\d+$/.test(res)) continue;
    add(parseInt(res, 10), attrs.src);
  }
  if (!Object.keys(byQuality).length) {
    for (const m of matchAll(RE_WAP_PLAYER, html)) add(parseInt(m[1], 10), m[2]);
  }
  return Object.keys(byQuality)
    .map((q) => byQuality[parseInt(q, 10)])
    .sort((a, b) => b.quality - a.quality);
}

/** True when the page shows the Jutsu+ gate or only placeholder sources. */
export function isGated(html: string): boolean {
  if (html.indexOf(GATED_MARK) >= 0) return true;
  const found = parseSources(html);
  return found.length > 0 && found.every((s) => isPlaceholderSource(s.url));
}

/** `(introStart, introEnd, outroStart)` in seconds from the page's player globals; null for what is absent or makes
 * no sense: the opening needs both ends with `introEnd > introStart` and `introEnd` before the end of the video;
 * the ending must start after the opening and before the video ends. */
export function parseTimecodes(
  script: string,
  durationS: number | null,
): { introStartS: number | null; introEndS: number | null; outroStartS: number | null } {
  let introStart = num(RE_VIDEO_INTRO_START, script);
  let introEnd = num(RE_VIDEO_INTRO_END, script);
  let outroStart = num(RE_VIDEO_OUTRO_START, script);
  if (
    introStart === null ||
    introEnd === null ||
    introEnd <= introStart ||
    (durationS !== null && introEnd >= durationS)
  ) {
    introStart = introEnd = null;
  }
  if (
    outroStart !== null &&
    (outroStart <= (introEnd || 0) || (durationS !== null && outroStart >= durationS))
  ) {
    outroStart = null;
  }
  return { introStartS: introStart, introEndS: introEnd, outroStartS: outroStart };
}

/** Ids, timecodes, resume point, next link… of an episode page; sources are the playable ones (may be empty).
 * Throws SiteParseError only when neither a player id nor a recognisable path is there. */
export function parseEpisodeMeta(html: string, path: string): EpisodeMeta {
  const clean0 = path.replace(/^\/+/, "");
  const parsed = RE_EPISODE_PATH.exec(clean0);
  const script = decodePviewBlob(html) + "\n" + html; // globals sit in the blob (category, season…) or in plain script (id)
  const pviewId = str(RE_PVIEW_ID, script);
  let slug: string;
  let number: number;
  let season: number | null;
  if (parsed) {
    slug = parsed[1];
    number = parseInt(parsed[4], 10);
    season = parsed[2] ? parseInt(parsed[2], 10) : null;
  } else {
    slug = str(RE_PVIEW_ANIME, script) || "";
    number = num(RE_PVIEW_EPISODE, script) || 0;
    season = num(RE_PVIEW_SEASON, script) || null;
  }
  if (pviewId === null && !parsed) {
    throw new SiteParseError("episode " + clean0 + ": neither pview_id nor a recognisable path");
  }
  const h1 = RE_EPISODE_H1.exec(html);
  const title = RE_EPISODE_TITLE.exec(html);
  let durationS = num(RE_VIDEO_DURATION, script);
  if (durationS === null) {
    const meta = RE_META_DURATION.exec(html);
    durationS = meta ? parseIsoDuration(meta[1]) : null;
  }
  const next = RE_NEXT_EPISODE.exec(html);
  const poster = RE_EPISODE_POSTER.exec(html);
  const animeName = RE_EPISODE_ANIME_NAME.exec(html);
  const tc = parseTimecodes(script, durationS);
  const category = str(RE_PVIEW_CATEGORY, script);
  const resume = num(RE_EPISODE_LOGGED_START, script);

  const out: EpisodeMeta = {
    path: clean0,
    slug,
    label: h1 ? clean(h1[1]) : "",
    number,
    sources: parseSources(html).filter((s) => !isPlaceholderSource(s.url)),
  };
  if (animeName && clean(animeName[1])) out.animeTitle = clean(animeName[1]);
  if (title && clean(title[1])) out.title = clean(title[1]);
  if (season !== null) out.season = season;
  if (pviewId !== null) out.pviewId = pviewId;
  if (category !== null) out.category = category;
  if (durationS !== null) out.durationS = durationS;
  if (resume !== null) out.resumeS = resume;
  if (tc.introStartS !== null && tc.introEndS !== null) {
    out.introStartS = tc.introStartS;
    out.introEndS = tc.introEndS;
  }
  if (tc.outroStartS !== null) out.outroStartS = tc.outroStartS;
  if (next) out.nextPath = next[1];
  if (poster) out.poster = decodeEntities(poster[1]);
  return out;
}

/** parseEpisodeMeta plus the source rules: anonymous placeholders → LoginRequiredError; logged-in placeholders or
 * the Jutsu+ gate → GatedError; no `<source>` tag at all → SiteParseError. */
export function parseEpisode(html: string, path: string): EpisodeMeta {
  const where = "episode " + path.replace(/^\/+/, "");
  const found = parseSources(html);
  if (!found.length) throw new SiteParseError(where + ": no <source> tags");
  const state = parseLoginState(html);
  const meta = parseEpisodeMeta(html, path);
  if (!meta.sources.length) {
    if (state.anonymous) throw new LoginRequiredError(where + ": anonymous page (placeholder sources)");
    throw new GatedError(where + ": only placeholder sources (Jutsu+ required)");
  }
  if (html.indexOf(GATED_MARK) >= 0 && !state.anonymous) {
    throw new GatedError(where + ": the Jutsu+ gate is shown");
  }
  return meta;
}

function num(re: RegExp, text: string): number | null {
  const m = re.exec(text);
  return m ? parseInt(m[1], 10) : null;
}

function str(re: RegExp, text: string): string | null {
  const m = re.exec(text);
  return m ? m[1] : null;
}
