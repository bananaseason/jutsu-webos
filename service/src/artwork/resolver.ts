// Resolves the artwork of a list of anime: AniList (batched searches, strategies of matcher.ts), then Kitsu for a wide
// image when AniList has no bannerImage, and Kitsu as a source of its own when AniList has no confident match.
import type { ArtworkInfo, ArtworkQuery } from "../../../shared/types";
import { matchAniList } from "./matcher";
import { MIN_SCORE, bestMatch, queries, slugTitle } from "./match";
import type { AnimeInfo, Candidate } from "./match";
import { SLUG_MIN_SCORE } from "./matcher";
import { ProviderError, SearchBatcher } from "./providers";
import type { AniListClient, KitsuClient } from "./providers";

export const MAX_ITEMS = 30;
export const MAX_ENRICH = 5;
export const KITSU_QUERIES = 2;

export interface ResolveDeps {
  anilist: Pick<AniListClient, "searchBatch">;
  kitsu: Pick<KitsuClient, "search">;
  /** reads «Оригинальное название» and the years from the anime's page (throttled by the caller) */
  enrich?: (slug: string) => Promise<{ original?: string; years?: number[]; episodes?: number } | null>;
  /** the call's wall-clock deadline (ms since the epoch); unfinished items are left out of the result */
  deadline: number;
  batchWindowMs?: number;
  log?: (line: string) => void;
}

function toInfo(q: ArtworkQuery): AnimeInfo {
  const info: AnimeInfo = { slug: q.slug, titleRu: q.title || "", aliases: [] };
  if (q.originalTitle) info.titleEn = q.originalTitle;
  if (q.episodes && q.episodes > 0) info.episodeCount = q.episodes;
  return info;
}

function artOf(c: Candidate, source: "anilist" | "kitsu", banner?: string): ArtworkInfo {
  const art: ArtworkInfo = { source };
  if (c.cover) art.cover = c.cover;
  const b = banner || c.banner;
  if (b) art.banner = b;
  if (c.color) art.color = c.color;
  return art;
}

/** `art[slug]`: the art, null = no confident match; a slug that is absent could not be decided now (try later). */
export async function resolveArtwork(
  items: ArtworkQuery[],
  deps: ResolveDeps,
): Promise<{ [slug: string]: ArtworkInfo | null }> {
  const batcher = new SearchBatcher(deps.anilist, deps.deadline, deps.batchWindowMs);
  const log = deps.log || (() => undefined);
  const out: { [slug: string]: ArtworkInfo | null } = {};
  let enriched = 0;

  const kitsuBest = async (
    info: AnimeInfo,
    qs: string[],
    years: number[],
    minScore: number,
    ambiguity: boolean,
  ): Promise<Candidate | null> => {
    for (let i = 0; i < qs.length; i++) {
      const found = await deps.kitsu.search(qs[i], deps.deadline);
      const hit = bestMatch(info, found, {
        minScore,
        queries: [qs[i]],
        years,
        ambiguityGap: ambiguity ? 3 : 0,
      });
      if (hit) return hit.cand;
    }
    return null;
  };

  const one = async (q: ArtworkQuery): Promise<void> => {
    const info = toInfo(q);
    const years = (q.years || []).filter((y) => y > 1900 && y < 2100);
    let pageOriginals: string[] = [];
    try {
      const hit = await matchAniList(info, (query) => batcher.search(query), {
        originals: q.originalTitle ? [q.originalTitle] : [],
        years,
        enrich: deps.enrich
          ? async () => {
              if (enriched >= MAX_ENRICH) return null;
              enriched++;
              try {
                const page = await deps.enrich!(q.slug);
                if (page && page.years && page.years.length) years.splice(0, years.length, ...page.years);
                if (page && page.original) pageOriginals = [page.original];
                return page;
              } catch (e) {
                log("artwork: page read failed for " + q.slug + ": " + (e as Error).message);
                return null;
              }
            }
          : undefined,
      });
      if (hit) {
        let banner = hit.cand.banner;
        if (!banner) {
          // Kitsu's cover image is the wide one; the AniList entry's own titles are the best query for it
          try {
            const titles = hit.cand.titles.slice(0, hit.cand.titles.length - hit.cand.synonyms.length);
            const k = await kitsuBest(
              {
                slug: q.slug,
                titleRu: "",
                titleEn: titles[0],
                aliases: titles.slice(1),
                episodeCount: hit.cand.episodes,
              },
              titles.slice(0, KITSU_QUERIES),
              hit.cand.year ? [hit.cand.year] : [],
              MIN_SCORE,
              false,
            );
            if (k && k.banner) banner = k.banner;
          } catch (e) {
            log("artwork: kitsu banner lookup failed for " + q.slug + ": " + (e as Error).message);
          }
        }
        out[q.slug] = artOf(hit.cand, "anilist", banner);
        log(
          "artwork: " +
            q.slug +
            " -> anilist " +
            hit.cand.id +
            " «" +
            (hit.cand.titles[0] || "?") +
            "» (" +
            hit.strategy +
            " " +
            Math.round(hit.score) +
            (banner ? ", banner" : "") +
            ")",
        );
        return;
      }
      // AniList has nothing confident: Kitsu on its own (Python: provider order anilist → kitsu)
      const originals = q.originalTitle ? [q.originalTitle] : pageOriginals;
      const kinfo: AnimeInfo = { ...info };
      if (!kinfo.titleEn && originals[0]) kinfo.titleEn = originals[0];
      const qs = queries(kinfo).slice(0, KITSU_QUERIES);
      let k = await kitsuBest(kinfo, qs, years, MIN_SCORE, false);
      if (!k) {
        const slugQ = slugTitle(q.slug);
        if (slugQ && qs.indexOf(slugQ) < 0) k = await kitsuBest(kinfo, [slugQ], years, SLUG_MIN_SCORE, true);
      }
      out[q.slug] = k && k.cover ? artOf(k, "kitsu") : null;
      log("artwork: " + q.slug + " -> " + (k ? "kitsu " + k.id : "no match"));
    } catch (e) {
      if (!(e instanceof ProviderError)) throw e;
      log("artwork: " + q.slug + " undecided: " + e.message);
    }
  };

  await Promise.all(items.map(one));
  return out;
}
