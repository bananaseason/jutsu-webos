import { matchAll } from "../../../shared/util";
import type { AnimeCard, Home, NewEpisodeItem, QueueItem } from "../../../shared/types";
import { parseLoginState } from "./parse-login";
import {
  RE_EPISODE_PATH,
  RE_HOME_NEW_ITEM,
  RE_HOME_QUEUE_BLOCK,
  RE_HOME_QUEUE_EPISODE,
  RE_HOME_QUEUE_HREF,
  RE_HOME_QUEUE_IDS,
  RE_HOME_QUEUE_IMAGE,
  RE_HOME_QUEUE_PROGRESS,
  RE_HOME_QUEUE_TITLE,
  RE_HOME_REC_ITEM,
  absoluteUrl,
  posterUrl,
} from "./regex";
import { clean, decodeEntities } from "./text";

/** The account's front page: «На очереди» (the site's continue-watching list, in the site's order), «Рекомендации»,
 * «Новые серии». Each block is read in document order, duplicates dropped. An anonymous page gives `loggedIn: false`
 * and an empty queue (the blocks are not the visitor's). Never throws. */
export function parseHome(html: string): Home {
  const state = parseLoginState(html);
  const loggedIn = !!state.loginHash;
  return {
    loggedIn,
    queue: loggedIn ? parseQueue(html) : [],
    newEpisodes: parseNewEpisodes(html),
    recommendations: loggedIn ? parseRecommendations(html) : [],
  };
}

export function parseQueue(html: string): QueueItem[] {
  const items: QueueItem[] = [];
  const seen: { [path: string]: boolean } = {};
  for (const b of matchAll(RE_HOME_QUEUE_BLOCK, html)) {
    const block = b[1];
    const href = RE_HOME_QUEUE_HREF.exec(block);
    const parsed = href ? RE_EPISODE_PATH.exec(href[1]) : null;
    if (!href || !parsed) continue;
    const path = href[1];
    if (seen[path]) continue;
    seen[path] = true;
    const slug = parsed[1];
    const title = RE_HOME_QUEUE_TITLE.exec(block);
    const label = RE_HOME_QUEUE_EPISODE.exec(block);
    const image = RE_HOME_QUEUE_IMAGE.exec(block);
    const progress = RE_HOME_QUEUE_PROGRESS.exec(block);
    const ids = RE_HOME_QUEUE_IDS.exec(block);
    const labelText = label ? clean(label[1]) : "";
    const season = parsed[2] ? parseInt(parsed[2], 10) : seasonFromLabel(labelText);
    const item: QueueItem = {
      slug,
      title: title ? clean(title[1]) : slug,
      episodePath: path,
      episodeLabel: labelText,
      poster: image ? absoluteUrl(image[1]) : posterUrl(slug),
      progressPct: progress ? Math.max(0, Math.min(100, parseInt(progress[1], 10))) : 0,
      number: parseInt(parsed[4], 10),
    };
    if (parsed[3] === "episode" && season !== null) item.season = season;
    if (ids) {
      item.pviewId = ids[1];
      item.category = ids[2];
    }
    items.push(item);
  }
  return items;
}

/** "4 серия (3 сезон)" → 3, for a season label without `season-K` in the path. */
function seasonFromLabel(label: string): number | null {
  const m = /\((\d+)\s*сезон/.exec(label);
  return m ? parseInt(m[1], 10) : null;
}

export function parseRecommendations(html: string): AnimeCard[] {
  const cards: AnimeCard[] = [];
  const seen: { [slug: string]: boolean } = {};
  for (const m of matchAll(RE_HOME_REC_ITEM, html)) {
    const slug = m[1];
    if (seen[slug]) continue;
    seen[slug] = true;
    const card: AnimeCard = { slug, title: clean(m[3]), poster: m[2] ? absoluteUrl(m[2]) : posterUrl(slug) };
    const blurb = clean(m[4] || "");
    if (blurb) card.info = blurb;
    cards.push(card);
  }
  return cards;
}

export function parseNewEpisodes(html: string): NewEpisodeItem[] {
  const items: NewEpisodeItem[] = [];
  const seen: { [path: string]: boolean } = {};
  for (const m of matchAll(RE_HOME_NEW_ITEM, html)) {
    const path = m[2];
    const parsed = RE_EPISODE_PATH.exec(path);
    if (!parsed || seen[path]) continue;
    seen[path] = true;
    const item: NewEpisodeItem = {
      slug: parsed[1],
      title: clean(m[1]),
      label: clean(m[4]),
      episodePath: path,
    };
    if (m[3]) item.preview = absoluteUrl(decodeEntities(m[3]));
    items.push(item);
  }
  return items;
}
