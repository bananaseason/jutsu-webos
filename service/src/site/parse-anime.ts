import { matchAll } from "../../../shared/util";
import type { AnimeDetails, EpisodeRef, SeasonGroup } from "../../../shared/types";
import { NotFoundError, SiteParseError } from "./errors";
import {
  EPISODE_LIST_END,
  EPISODE_LIST_START,
  FILLER_MARK,
  FILMS_HEADING_CLASS,
  RE_ANIME_AGE,
  RE_ANIME_ALT_NAME,
  RE_ANIME_DESCRIPTION,
  RE_ANIME_FACTS,
  RE_ANIME_FACT_LINK,
  RE_ANIME_GENRES_LINE,
  RE_ANIME_H1,
  RE_ANIME_NAME,
  RE_ANIME_NOT_FOUND,
  RE_ANIME_ONGOING,
  RE_ANIME_ORIGINAL,
  RE_ANIME_POSTER,
  RE_ANIME_SITE_RATING,
  RE_ANIME_SITE_VOTES,
  RE_ANIME_THEMES_LINE,
  RE_ANIME_YEARS_LINE,
  RE_DESCRIPTION_NOISE,
  RE_EPISODE_PATH,
  RE_HUB_H1,
  RE_HUB_SECTION,
  RE_LIST_TOKEN,
  RE_SEASON_HEADING_NUMBER,
  RE_SEASON_PATH,
  RE_SECTION_FILM,
  RE_SECTION_H1,
  WATCHED_BUTTON_MARK,
  absoluteUrl,
  posterUrl,
} from "./regex";
import { clean, stripTags } from "./text";

export interface FactTag {
  /** the site's filter key ("adventure") */
  key: string;
  label: string;
}

/** The facts block of an anime page. `AnimeDetails` carries only part of it; the rest is here for later use. */
export interface AnimeFacts {
  genres: FactTag[];
  themes: FactTag[];
  /** release years, ascending, unique */
  years: number[];
  originalTitle?: string;
  ageRating?: number;
  description?: string;
  siteRating?: number;
  siteVotes?: number;
  ongoing: boolean;
}

/** Section paths ("naruuto/season-1", "naruuto/film") of a franchise hub; [] for a normal anime page. */
export function hubSections(html: string): string[] {
  if (!RE_HUB_H1.test(html)) return [];
  return matchAll(RE_HUB_SECTION, html).map((m) => m[1]);
}

/** An anime page → AnimeDetails. A franchise hub (see hubSections) needs `hubPages` (section path → decoded html) and
 * is merged into one anime: the hub's title and first tile, a numbered season per season page, the films. */
export function parseAnime(
  html: string,
  slug: string,
  hubPages?: { [section: string]: string },
): AnimeDetails {
  const sections = hubSections(html);
  if (sections.length) return parseHub(html, slug, hubPages || {});
  return parseAnimePage(html, slug);
}

export function parseAnimePage(html: string, slug: string): AnimeDetails {
  if (RE_ANIME_NOT_FOUND.test(html)) throw new NotFoundError("anime " + slug + ": not found page");
  const name = RE_ANIME_NAME.exec(html);
  const h1 = RE_ANIME_H1.exec(html);
  const raw = name ? name[1] : h1 ? h1[1] : null;
  if (raw === null) throw new SiteParseError("anime " + slug + ": no title found");
  const facts = parseAnimeFacts(html);
  const alt = RE_ANIME_ALT_NAME.exec(html);
  const poster = RE_ANIME_POSTER.exec(html);
  return buildDetails(
    slug,
    clean(raw),
    poster ? absoluteUrl(poster[1]) : posterUrl(slug),
    facts,
    parseEpisodeList(html, slug),
    alt ? clean(alt[1]) : "",
  );
}

function buildDetails(
  slug: string,
  title: string,
  poster: string,
  facts: AnimeFacts,
  seasons: SeasonGroup[],
  altTitle: string,
): AnimeDetails {
  const out: AnimeDetails = {
    slug,
    title,
    poster,
    genres: facts.genres.map((g) => g.label),
    ongoing: facts.ongoing,
    seasons,
  };
  if (facts.originalTitle) out.originalTitle = facts.originalTitle;
  if (altTitle) out.altTitle = altTitle;
  if (facts.description) out.description = facts.description;
  if (facts.years.length) out.years = facts.years.join(", ");
  if (facts.ageRating !== undefined) out.ageRating = facts.ageRating;
  return out;
}

/** A franchise hub and its section pages → one anime (hub title, first tile, facts of the first season page). */
export function parseHub(html: string, slug: string, pages: { [section: string]: string }): AnimeDetails {
  const h1 = RE_HUB_H1.exec(html);
  const tiles = matchAll(RE_HUB_SECTION, html);
  if (!h1 || !tiles.length) throw new SiteParseError("anime " + slug + ": not a hub page");
  const seasons: SeasonGroup[] = [];
  let first: string | null = null;
  let ongoing = RE_ANIME_ONGOING.test(html);
  for (const tile of tiles) {
    const path = tile[1];
    const page = pages[path];
    if (page === undefined) throw new SiteParseError("anime " + slug + ": hub section " + path + " not read");
    if (RE_ANIME_ONGOING.test(page)) ongoing = true;
    const nameM = RE_SECTION_H1.exec(page);
    const title = nameM ? clean(nameM[1]) : "";
    const section = RE_SEASON_PATH.exec(path + "/");
    if (section) {
      if (first === null) first = page;
      const episodes: EpisodeRef[] = [];
      for (const arc of parseEpisodeList(page, slug)) for (const ep of arc.episodes) episodes.push(ep);
      seasons.push({ title: title || section[2] + " сезон", season: parseInt(section[2], 10), episodes });
      continue;
    }
    const films: EpisodeRef[] = [];
    for (const f of matchAll(RE_SECTION_FILM, page)) {
      const parsed = RE_EPISODE_PATH.exec(f[1]);
      if (!parsed) continue;
      films.push({
        path: f[1],
        number: parseInt(parsed[4], 10),
        kind: "film",
        label: clean(f[2]),
        watched: false,
      });
    }
    if (films.length) seasons.push({ title: title || "Фильмы", episodes: films });
  }
  if (first === null) throw new SiteParseError("anime " + slug + ": hub without a season page");
  const facts = parseAnimeFacts(first);
  facts.ongoing = ongoing;
  return buildDetails(slug, clean(h1[1]), absoluteUrl(tiles[0][2]), facts, seasons, "");
}

function tags(facts: string, lineRe: RegExp): FactTag[] {
  const line = lineRe.exec(facts);
  if (!line) return [];
  return matchAll(RE_ANIME_FACT_LINK, line[1]).map((m) => ({ key: m[1], label: clean(m[2]) }));
}

/** The facts block under the episode list: genres, themes, years, original title, age rating, the Russian
 * description (hidden SEO words removed) and the site's own rating. Missing parts stay empty; never throws. */
export function parseAnimeFacts(html: string): AnimeFacts {
  const factsM = RE_ANIME_FACTS.exec(html);
  const facts = factsM ? factsM[1] : "";
  const yearSet: { [y: number]: boolean } = {};
  for (const t of tags(facts, RE_ANIME_YEARS_LINE))
    if (/^\d+$/.test(t.label)) yearSet[parseInt(t.label, 10)] = true;
  const original = RE_ANIME_ORIGINAL.exec(facts);
  const age = RE_ANIME_AGE.exec(facts);
  const rating = RE_ANIME_SITE_RATING.exec(html);
  const votes = RE_ANIME_SITE_VOTES.exec(html);
  const out: AnimeFacts = {
    genres: tags(facts, RE_ANIME_GENRES_LINE),
    themes: tags(facts, RE_ANIME_THEMES_LINE),
    years: Object.keys(yearSet)
      .map((y) => parseInt(y, 10))
      .sort((a, b) => a - b),
    ongoing: RE_ANIME_ONGOING.test(html),
  };
  if (original && clean(original[1])) out.originalTitle = clean(original[1]);
  if (age) out.ageRating = parseInt(age[1], 10);
  const description = parseDescription(html);
  if (description) out.description = description;
  if (rating) out.siteRating = parseFloat(rating[1]);
  if (votes) out.siteVotes = parseInt(votes[1], 10);
  return out;
}

/** The synopsis paragraph as plain text: `<i>` noise and the «обзор» link dropped, `<br>` → line breaks. */
export function parseDescription(html: string): string {
  const m = RE_ANIME_DESCRIPTION.exec(html);
  if (!m) return "";
  const noise = new RegExp(RE_DESCRIPTION_NOISE.source, "g");
  const text = stripTags(m[1].replace(noise, "").replace(/<br\s*\/?>/gi, "\n"));
  return text
    .split("\n")
    .map((line) => clean(line))
    .filter((line) => line !== "")
    .join("\n");
}

/** Walk the episode block in document order: season links, headings and episode buttons. Empty groups are dropped. */
export function parseEpisodeList(html: string, slug: string): SeasonGroup[] {
  const start = html.indexOf(EPISODE_LIST_START);
  if (start < 0) throw new SiteParseError("anime " + slug + ": episode list not found");
  const end = html.indexOf(EPISODE_LIST_END, start);
  const section = html.slice(start, end > start ? end : html.length);
  const seasons: SeasonGroup[] = [];
  let current: SeasonGroup | null = null;
  let pendingPath: string | null = null;
  for (const m of matchAll(RE_LIST_TOKEN, section)) {
    if (m[1] !== undefined) {
      // a season link precedes the heading of a numbered season
      pendingPath = m[1].replace(/\/+$/, "") + "/";
      continue;
    }
    if (m[3] !== undefined) {
      const text = clean(m[5]);
      if (m[3].split(/\s+/).indexOf(FILMS_HEADING_CLASS) >= 0) {
        current = { title: text, episodes: [] };
      } else {
        const number = seasonNumber(pendingPath, text);
        current =
          number !== null ? { title: text, season: number, episodes: [] } : { title: text, episodes: [] };
      }
      pendingPath = null;
      seasons.push(current);
      continue;
    }
    const parsed = RE_EPISODE_PATH.exec(m[6]);
    if (!parsed || parsed[1] !== slug) continue;
    if (current === null) {
      // episodes without any heading (a single-season anime without arcs)
      current = { title: "", episodes: [] };
      seasons.push(current);
    }
    const kind = parsed[3] === "film" ? "film" : "episode";
    const ref: EpisodeRef = {
      path: m[6],
      number: parseInt(parsed[4], 10),
      kind,
      label: clean(m[8]),
      watched: watchedMark(m[0]) && m[10] === undefined,
    };
    if (m[10] !== undefined) ref.progressPct = Math.max(0, Math.min(100, parseInt(m[10], 10)));
    if (kind === "episode" && parsed[2]) ref.season = parseInt(parsed[2], 10);
    if (m[9] !== undefined && m[9].toLowerCase().indexOf(FILLER_MARK) >= 0) ref.filler = true;
    current.episodes.push(ref);
  }
  return seasons.filter((s) => s.episodes.length > 0);
}

function seasonNumber(path: string | null, heading: string): number | null {
  if (path) {
    const m = RE_SEASON_PATH.exec(path);
    if (m) return parseInt(m[2], 10);
  }
  const m = RE_SEASON_HEADING_NUMBER.exec(heading);
  return m ? parseInt(m[1], 10) : null;
}

/** True when the logged-in anime page flags the episode button as watched. */
function watchedMark(buttonHtml: string): boolean {
  const classes = /class="([^"]*)"/.exec(buttonHtml);
  return !!classes && classes[1].split(/\s+/).indexOf(WATCHED_BUTTON_MARK) >= 0;
}
