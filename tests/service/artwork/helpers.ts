import type { Candidate } from "../../../service/src/artwork/match";
import type { Clock } from "../../../service/src/artwork/providers";

let n = 0;
/** an AniList-like candidate; `official` = romaji, english, native (any may be empty) */
export function cand(
  official: string[],
  extra: Partial<Candidate> & { synonyms?: string[] } = {},
): Candidate {
  const synonyms = extra.synonyms || [];
  n++;
  return {
    source: "anilist",
    id: extra.id || String(1000 + n),
    titles: official.filter(Boolean).concat(synonyms),
    synonyms,
    cover: "cover" in extra ? extra.cover : "https://s4.anilist.co/c" + n + ".jpg",
    banner: extra.banner,
    year: extra.year,
    episodes: extra.episodes,
    format: extra.format,
    rank: extra.rank || 0,
  };
}

/** ranks a list the way a provider would */
export function ranks(list: Candidate[]): Candidate[] {
  return list.map((c, i) => ({ ...c, rank: i }));
}

/** virtual time: sleep() advances it */
export function fakeClock(start = 1_000_000): Clock & { t: number; slept: number[] } {
  const c = {
    t: start,
    slept: [] as number[],
    now: () => c.t,
    sleep: (ms: number) => {
      c.slept.push(ms);
      c.t += ms;
      return Promise.resolve();
    },
  };
  return c;
}
