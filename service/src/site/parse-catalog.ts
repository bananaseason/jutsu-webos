import { matchAll } from "../../../shared/util";
import type { AnimeCard, CatalogFilters, CatalogPage, FilterOption } from "../../../shared/types";
import { SiteParseError } from "./errors";
import {
  CATALOG_PAGE_SIZE,
  CATALOG_VIEWED_CLASS,
  FILTER_CLASS_ORDER,
  FILTER_CLASS_TYPE,
  FILTER_CLASS_YEAR,
  ORDER_DEFAULT,
  RE_CATALOG_ITEM,
  RE_CATALOG_NEXT_PAGE,
  RE_FILTER_OPTION,
  RE_ITEM_IMAGE,
  RE_ITEM_LINES,
  RE_ITEM_NAME,
  RE_ITEM_ONGOING,
  RE_ITEM_YEAR,
  SEARCH_EMPTY,
  SORT_RATING,
  absoluteUrl,
  posterUrl,
} from "./regex";
import { clean, stripTags } from "./text";

/** Catalogue / search / browse blocks → cards, in document order. The literal answer "empty" (nothing found) gives
 * an empty page. `hasMore` is the site's rule: a full page of 30 means there may be another. */
export function parseCatalog(html: string, page: number): CatalogPage {
  if (html.trim() === SEARCH_EMPTY) return { items: [], page, hasMore: false };
  const items = parseCatalogCards(html);
  return { items, page, hasMore: items.length >= CATALOG_PAGE_SIZE };
}

export function parseCatalogCards(html: string): AnimeCard[] {
  const cards: AnimeCard[] = [];
  for (const m of matchAll(RE_CATALOG_ITEM, html)) {
    const block = m[4];
    const name = RE_ITEM_NAME.exec(block);
    if (!name) continue;
    const slug = m[3];
    const image = RE_ITEM_IMAGE.exec(block);
    const lines = RE_ITEM_LINES.exec(block);
    const year = RE_ITEM_YEAR.exec(block);
    const card: AnimeCard = {
      slug,
      title: clean(name[1]),
      poster: image ? absoluteUrl(image[1]) : posterUrl(slug),
      ongoing: RE_ITEM_ONGOING.test(block),
    };
    // "4 сезона<br>89 серий<br>2 фильма" → "4 сезона, 89 серий, 2 фильма"
    const info = lines ? clean(stripTags(lines[1].replace(/<br\s*\/?>/gi, ", "))) : "";
    if (info) card.info = info;
    if (year) card.year = parseInt(year[1], 10);
    if (m[1].split(/\s+/).indexOf(CATALOG_VIEWED_CLASS) >= 0) card.inMyList = true;
    cards.push(card);
  }
  return cards;
}

/** Number of the next catalogue page from the «Вперед» link of the full page (null on the last page). */
export function parseNextPage(html: string): number | null {
  const m = RE_CATALOG_NEXT_PAGE.exec(html);
  return m ? parseInt(m[1], 10) : null;
}

/** The filter panel of `/anime/`: genres, «Тип» (themes), years, orders. The site's default order key becomes
 * "rating". Throws SiteParseError when the panel is gone. */
export function parseFilters(html: string): CatalogFilters {
  const result: CatalogFilters = { genres: [], types: [], years: [], orders: [] };
  for (const m of matchAll(RE_FILTER_OPTION, html)) {
    const flags = m[1].split(/\s+/);
    const label = clean(m[3]);
    if (flags.indexOf(FILTER_CLASS_ORDER) >= 0) {
      const option: FilterOption = { key: m[2] === ORDER_DEFAULT ? SORT_RATING : m[2], label };
      result.orders.push(option);
    } else if (flags.indexOf(FILTER_CLASS_YEAR) >= 0) {
      result.years.push({ key: m[2], label });
    } else if (flags.indexOf(FILTER_CLASS_TYPE) >= 0) {
      result.types.push({ key: m[2], label });
    } else {
      result.genres.push({ key: m[2], label });
    }
  }
  if (!(result.genres.length && result.years.length && result.orders.length)) {
    throw new SiteParseError("catalogue filters not found on /anime/");
  }
  return result;
}
