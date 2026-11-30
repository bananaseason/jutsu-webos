import { useEffect, useRef, useState } from "preact/hooks";
import type { AnimeCard, AnimeDetails, ArtworkQuery } from "../../../shared/types";
import { knownImage, resolveImage } from "./image";
import { lookupArt, subscribeArt, wantArt } from "./loader";

export type ArtWant = "cover" | "wide";

export interface ArtPick {
  /** what to show: the art's URL once it loads, else the placeholder (the site's thumbnail) */
  src: string | undefined;
  /** which image of the art `src` is (undefined while the placeholder shows) */
  kind: "cover" | "banner" | undefined;
  color: string | undefined;
}

/** «1 сезон, 1180 серий» → 1180 */
export function episodesOfInfo(info: string | undefined): number | undefined {
  const m = info ? /(\d+)\s*сери/i.exec(info) : null;
  return m ? parseInt(m[1], 10) : undefined;
}

export function queryOfCard(c: Pick<AnimeCard, "slug" | "title" | "year" | "info">): ArtworkQuery {
  const q: ArtworkQuery = { slug: c.slug, title: c.title };
  if (c.year) q.years = [c.year];
  const e = episodesOfInfo(c.info);
  if (e) q.episodes = e;
  return q;
}

/** the richest query: the anime page knows the original title, all years and the real episode count */
export function queryOfAnime(slug: string, d: AnimeDetails): ArtworkQuery {
  const q: ArtworkQuery = { slug, title: d.title };
  if (d.originalTitle) q.originalTitle = d.originalTitle;
  const years = (d.years || "").match(/\d{4}/g);
  if (years) q.years = years.map((y) => parseInt(y, 10));
  let n = 0;
  d.seasons.forEach((g) => g.episodes.forEach((e) => (n += e.kind === "episode" ? 1 : 0)));
  if (n > 0) q.episodes = n;
  return q;
}

function choose(slug: string, want: ArtWant): { url?: string; kind?: "cover" | "banner"; color?: string } {
  const l = lookupArt(slug);
  if (l.state !== "hit") return {};
  const a = l.art;
  const color = a.color && /^(#[0-9a-f]{3,8}|hsl\([0-9, %.]+\))$/i.test(a.color) ? a.color : undefined;
  if (want === "wide" && a.banner) return { url: a.banner, kind: "banner", color };
  if (a.cover) return { url: a.cover, kind: "cover", color };
  return {};
}

/**
 * The best image of an anime: its AniList cover / banner when known and loadable, else `placeholder` (the site's
 * thumbnail, shown at once). Asks the service for the art in the background; re-renders only when this anime's own
 * art changed. With no `query` it is inert.
 */
export function useArtImage(
  query: ArtworkQuery | undefined,
  want: ArtWant,
  placeholder: string | undefined,
  priority = false,
): ArtPick {
  const slug = query ? query.slug : "";
  const [, bump] = useState(0);
  const seen = useRef("");
  const qref = useRef(query);
  qref.current = query;

  const wanted = slug ? choose(slug, want).url || "" : "";
  const [resolved, setResolved] = useState<{ url: string; src: string } | null>(null);

  // ask once per slug; re-render when the cache learned something about it
  useEffect(() => {
    if (!slug) return undefined;
    seen.current = String(choose(slug, want).url || lookupArt(slug).state);
    if (qref.current) wantArt(qref.current, priority);
    return subscribeArt(() => {
      const now = String(choose(slug, want).url || lookupArt(slug).state);
      if (now !== seen.current) {
        seen.current = now;
        bump((n) => n + 1);
      }
    });
  }, [slug, want, priority, query && query.originalTitle]);

  // make sure the image loads (direct, else through the proxy) before it replaces the placeholder
  useEffect(() => {
    if (!wanted) return undefined;
    let alive = true;
    resolveImage(wanted).then((src) => {
      if (alive && src) setResolved({ url: wanted, src });
    });
    return () => {
      alive = false;
    };
  }, [wanted]);

  if (wanted) {
    const known = knownImage(wanted);
    const src = known || (resolved && resolved.url === wanted ? resolved.src : undefined);
    if (src) {
      const c = choose(slug, want);
      return { src, kind: c.kind, color: c.color };
    }
  }
  return { src: placeholder, kind: undefined, color: undefined };
}
