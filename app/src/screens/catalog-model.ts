// Catalogue filter state → service params and chip labels (UX §3.4).
import type { Params } from "../../../shared/api";
import type { CatalogFilters, FilterOption } from "../../../shared/types";

export interface CatalogSel {
  /** keys of the «Жанр» block */
  genres: string[];
  /** keys of the «Тип» block (the site mixes both blocks into one path) */
  types: string[];
  years: string[];
  /** "" = the site's default order (the first of `orders`) */
  order: string;
}

export const EMPTY_SEL: CatalogSel = { genres: [], types: [], years: [], order: "" };

export function isFiltered(s: CatalogSel): boolean {
  return s.genres.length > 0 || s.types.length > 0 || s.years.length > 0 || s.order !== "";
}

export function toggleKey(list: string[], key: string): string[] {
  return list.indexOf(key) >= 0 ? list.filter((k) => k !== key) : list.concat([key]);
}

/** `catalog` params for a selection; the default order is not sent */
export function catalogParams(s: CatalogSel, page: number, defaultOrder?: string): Params<"catalog"> {
  const p: Params<"catalog"> = { page };
  const genres = s.genres.concat(s.types);
  if (genres.length) p.genres = genres;
  if (s.years.length) p.years = s.years;
  if (s.order && s.order !== defaultOrder) p.order = s.order;
  return p;
}

/** the selection with an order equal to the default stored as "" */
export function withOrder(s: CatalogSel, order: string, defaultOrder?: string): CatalogSel {
  return { ...s, order: order === defaultOrder ? "" : order };
}

function labelOf(options: FilterOption[], key: string): string {
  for (const o of options) if (o.key === key) return o.label;
  return key;
}

/** «Все» / the single chosen label / the number chosen */
export function multiLabel(options: FilterOption[], keys: string[], all: string): string {
  if (keys.length === 0) return all;
  if (keys.length === 1) return labelOf(options, keys[0]);
  return String(keys.length);
}

export function orderLabel(f: CatalogFilters | null, order: string): string {
  if (!f || f.orders.length === 0) return "";
  return labelOf(f.orders, order || f.orders[0].key);
}
