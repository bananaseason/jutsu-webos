// Port of jutsu-tv artwork/match.py: pick the provider hit that is the anime we have (fuzzy title match verified by
// release years and episode counts). Pure functions; the provider clients live in providers.ts.
import { ratio, wratio } from "./fuzz";

export const MIN_SCORE = 80;
export const RANK_PENALTY = 1.5;
export const EPISODE_PENALTY = 15;
export const SEASON_PENALTY = 5;
export const EPISODE_RATIO_OK = 0.5;
export const YEAR_PENALTY = 12;
export const YEAR_SLACK = 1; // AniList's seasonYear may be a year off the site's list
export const SHORT_QUERY = 5; // shorter normalised queries are compared as a whole
export const AMBIGUOUS_GAP = 3;
export const CERTAIN_SCORE = 95;

export type TitleKind = "all" | "official" | "synonyms";

/** One search hit of a provider, before matching. */
export interface Candidate {
  source: "anilist" | "kitsu";
  id: string;
  /** official titles first, then `synonyms` */
  titles: string[];
  synonyms: string[];
  cover?: string;
  banner?: string;
  color?: string;
  year?: number;
  episodes?: number;
  format?: string;
  /** position in the provider's result list (0 = best) */
  rank: number;
}

/** What the site tells about the anime (Python's core.models.Anime, the part the matcher reads). */
export interface AnimeInfo {
  slug: string;
  titleRu: string;
  /** «Оригинальное название» (romaji) */
  titleEn?: string;
  aliases: string[];
  episodeCount?: number;
}

// Python's `[^\w\s]` with re.UNICODE keeps letters and digits of every script; JS `\w` is ASCII only, so the
// punctuation / symbol blocks are listed instead (ASCII except "_", Latin-1, general punctuation, arrows and
// symbols, CJK and fullwidth punctuation).
const PUNCT_RANGES = [
  "\\u0000-\\u002f", // ASCII controls, space, punctuation up to "/" (digits stay)
  "\\u003a-\\u0040",
  "\\u005b-\\u005e",
  "\\u0060", // "_" (u005f) stays, like Python's \\w
  "\\u007b-\\u00a9",
  "\\u00ab-\\u00b4",
  "\\u00b6-\\u00b9",
  "\\u00bb-\\u00bf",
  "\\u00d7\\u00f7",
  "\\u2000-\\u206f", // general punctuation
  "\\u2190-\\u2bff", // arrows, symbols, dingbats (♪ ☆ ★)
  "\\u3000-\\u3004\\u3008-\\u3020\\u30fb", // CJK punctuation
  "\\uff01-\\uff0f\\uff1a-\\uff20\\uff3b-\\uff40\\uff5b-\\uff65", // fullwidth forms
];
const PUNCT = new RegExp("[" + PUNCT_RANGES.join("") + "]+", "g");

export function normalize(text: string): string {
  let s = text || "";
  if (typeof s.normalize === "function") s = s.normalize("NFKC");
  s = s.toLowerCase().replace(/ё/g, "е");
  return s.replace(PUNCT, " ").replace(/\s+/g, " ").trim();
}

/** Search strings in the order worth trying: original/English title, Russian title, aliases. */
export function queries(anime: AnimeInfo): string[] {
  const out: string[] = [];
  const seen: { [k: string]: boolean } = {};
  [anime.titleEn || "", anime.titleRu].concat(anime.aliases).forEach((value) => {
    const key = normalize(value || "");
    if (key && !seen[key]) {
      seen[key] = true;
      out.push((value || "").trim());
    }
  });
  return out;
}

/** jut.su slugs are mostly the romaji title; "" when the slug carries nothing readable. */
export function slugTitle(slug: string): string {
  const words = normalize(slug.replace(/[-_]/g, " "));
  return words.length >= 3 && !/^\d+$/.test(words.replace(/ /g, "")) ? words : "";
}

export function titleScore(query: string, titles: string[]): number {
  const nq = normalize(query);
  if (!nq) return 0;
  let best = 0;
  titles.forEach((title) => {
    const nt = normalize(title || "");
    if (nt) {
      const r = Math.min(nq.length, nt.length) < SHORT_QUERY ? ratio(nq, nt) : wratio(nq, nt);
      if (r > best) best = r;
    }
  });
  return best;
}

export function titlesOf(cand: Candidate, kind: TitleKind = "all"): string[] {
  if (kind === "all") return cand.titles;
  if (kind === "synonyms") return cand.synonyms.slice();
  return cand.titles.slice(0, cand.titles.length - cand.synonyms.length);
}

/** true when both sides know a year and the candidate started outside the site's years (± slack) */
export function yearConflict(cand: Candidate, years: number[], slack: number = YEAR_SLACK): boolean {
  if (!years.length || !cand.year) return false;
  return !(
    Math.min.apply(null, years) - slack <= cand.year && cand.year <= Math.max.apply(null, years) + slack
  );
}

export interface ScoreOptions {
  queries?: string[];
  kind?: TitleKind;
  years?: number[];
}

export function score(anime: AnimeInfo, cand: Candidate, opts: ScoreOptions = {}): number {
  const qs = opts.queries || queries(anime);
  const titles = titlesOf(cand, opts.kind || "all");
  let best = 0;
  qs.forEach((q) => {
    const s = titleScore(q, titles);
    if (s > best) best = s;
  });
  best -= cand.rank * RANK_PENALTY;
  if (anime.episodeCount && cand.episodes) {
    const r = Math.min(anime.episodeCount, cand.episodes) / Math.max(anime.episodeCount, cand.episodes);
    if (r < EPISODE_RATIO_OK) {
      // an entry far LONGER than the whole site listing is another show; one far shorter is usually a season
      best -= cand.episodes > anime.episodeCount ? EPISODE_PENALTY : SEASON_PENALTY;
    }
  }
  if (yearConflict(cand, opts.years || [])) best -= YEAR_PENALTY;
  return best;
}

/** Candidates with a cover, best score first (stable for ties, like Python's sorted). */
export function ranked(
  anime: AnimeInfo,
  candidates: Candidate[],
  opts: ScoreOptions = {},
): Array<{ score: number; cand: Candidate }> {
  return candidates
    .filter((c) => !!c.cover)
    .map((c, i) => ({ score: score(anime, c, opts), cand: c, i }))
    .sort((a, b) => b.score - a.score || a.i - b.i)
    .map((x) => ({ score: x.score, cand: x.cand }));
}

export interface BestOptions extends ScoreOptions {
  minScore?: number;
  /** > 0: a different candidate within that many points (best short of CERTAIN_SCORE) → no decision */
  ambiguityGap?: number;
}

export function bestMatch(
  anime: AnimeInfo,
  candidates: Candidate[],
  opts: BestOptions = {},
): { cand: Candidate; score: number } | null {
  const minScore = opts.minScore === undefined ? MIN_SCORE : opts.minScore;
  const order = ranked(anime, candidates, opts);
  if (!order.length || order[0].score < minScore) return null;
  const best = order[0];
  const gap = opts.ambiguityGap || 0;
  if (gap && best.score < CERTAIN_SCORE) {
    for (let i = 1; i < order.length; i++) {
      const o = order[i];
      if (o.score >= minScore && best.score - o.score < gap && o.cand.id !== best.cand.id) return null;
    }
  }
  return { cand: best.cand, score: best.score };
}
