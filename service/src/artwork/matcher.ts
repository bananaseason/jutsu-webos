// Port of jutsu-tv artwork/anilist.py (without the LLM strategy): which AniList entry is this jut.su anime?
// Strategies, in the order of how much they can be trusted:
//   original  the site's «Оригинальное название» against the entry's romaji / English / native titles
//   fuzzy     the same search, every title of the entry counts (synonyms included)
//   slug      jut.su slugs are mostly romaji: stricter score, and no second entry may be as good
//   synonym   the Russian title searched on AniList, matched against the fan synonyms; a weak match must lead
// Every accepted entry is verified against the release years (± 1) and the episode count (match.score).
import { bestMatch, normalize, queries, slugTitle } from "./match";
import type { AnimeInfo, Candidate, TitleKind } from "./match";
import { MIN_SCORE } from "./match";

export const SLUG_MIN_SCORE = 88;
export const SYNONYM_MIN_SCORE = 85;
export const MAX_RUSSIAN_QUERIES = 2;

export type Strategy = "original" | "fuzzy" | "slug" | "synonym";

export interface MatchResult {
  cand: Candidate;
  strategy: Strategy;
  score: number;
}

export interface MatchInput {
  /** original titles known, the facts block's first */
  originals?: string[];
  years?: number[];
  /**
   * Reads the anime page when nothing readable is known yet (no original title): called at most once, after the slug
   * strategy failed. Returns what the page tells; null = unavailable.
   */
  enrich?: () => Promise<{ original?: string; years?: number[]; episodes?: number } | null>;
}

function distinct(titles: string[]): string[] {
  const out: string[] = [];
  const seen: { [k: string]: boolean } = {};
  titles.forEach((t) => {
    const title = (t || "").trim();
    const key = normalize(title);
    if (key && !seen[key]) {
      seen[key] = true;
      out.push(title);
    }
  });
  return out;
}

/** Throws whatever `search` throws (a provider failure); resolves null when nothing is confident. */
export async function matchAniList(
  anime: AnimeInfo,
  search: (query: string) => Promise<Candidate[]>,
  input: MatchInput = {},
): Promise<MatchResult | null> {
  let originals = distinct(
    input.originals && input.originals.length ? input.originals : [anime.titleEn || ""],
  );
  let years = input.years || [];
  const slugQ = slugTitle(anime.slug);
  const asked: { [k: string]: boolean } = {};
  let info = anime;

  const find = async (query: string): Promise<Candidate[]> => {
    asked[normalize(query)] = true;
    return search(query);
  };
  const accept = (
    found: Candidate[],
    strategy: Strategy,
    qs: string[],
    kind: TitleKind,
    minScore?: number,
    ambiguity?: boolean,
  ): MatchResult | null => {
    const hit = bestMatch(info, found, {
      minScore: minScore === undefined ? MIN_SCORE : minScore,
      queries: qs.filter(Boolean),
      kind,
      years,
      ambiguityGap: ambiguity ? 3 : 0,
    });
    return hit ? { cand: hit.cand, strategy, score: hit.score } : null;
  };
  const byOriginals = async (): Promise<MatchResult | null> => {
    for (let i = 0; i < originals.length; i++) {
      const title = originals[i];
      if (asked[normalize(title)]) continue;
      const found = await find(title);
      const hit = accept(found, "original", [title], "official") || accept(found, "fuzzy", [title], "all");
      if (hit) return hit;
    }
    return null;
  };

  // (a) + (b): the original title(s)
  let hit = await byOriginals();
  if (hit) return hit;

  // slug words, when they are not a title we just searched
  if (slugQ && !asked[normalize(slugQ)]) {
    const found = await find(slugQ);
    hit = accept(found, "slug", [slugQ].concat(originals), "all", SLUG_MIN_SCORE, true);
    if (hit) return hit;
  }

  // the slug did not decide and nothing readable is known: read the anime page, then try its original title
  if (!originals.length && input.enrich) {
    const page = await input.enrich();
    if (page) {
      if (page.original) originals = distinct([page.original]);
      if (page.years && page.years.length) years = page.years;
      if (page.episodes && !anime.episodeCount) info = { ...anime, episodeCount: page.episodes };
      hit = await byOriginals();
      if (hit) return hit;
    }
  }

  // (c) the Russian title (and aliases) against the synonyms
  const russian: string[] = [];
  queries({ slug: anime.slug, titleRu: anime.titleRu, aliases: anime.aliases }).forEach((q) => {
    const key = normalize(q);
    if (!asked[key] && russian.indexOf(q) < 0) russian.push(q);
  });
  for (let i = 0; i < Math.min(russian.length, MAX_RUSSIAN_QUERIES); i++) {
    const query = russian[i];
    const found = await find(query);
    const proofs = [query].concat(originals, slugQ ? [slugQ] : []);
    hit = accept(found, "synonym", proofs, "all", SYNONYM_MIN_SCORE, true);
    if (hit) return hit;
  }
  return null;
}
