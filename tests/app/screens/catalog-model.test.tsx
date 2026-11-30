import { describe, expect, it } from "vitest";
import type { CatalogFilters } from "../../../shared/types";
import {
  catalogParams,
  EMPTY_SEL,
  isFiltered,
  multiLabel,
  orderLabel,
  toggleKey,
  withOrder,
} from "../../../app/src/screens/catalog-model";

const filters: CatalogFilters = {
  genres: [
    { key: "comedy", label: "Комедия" },
    { key: "drama", label: "Драма" },
  ],
  types: [{ key: "school", label: "Школа" }],
  years: [
    { key: "2024", label: "2024" },
    { key: "2015-2023", label: "2015-2023" },
  ],
  orders: [
    { key: "rating", label: "По рейтингу" },
    { key: "name", label: "По алфавиту" },
  ],
};

describe("catalogue filters → service params", () => {
  it("nothing chosen: only the page", () => {
    expect(catalogParams(EMPTY_SEL, 1, "rating")).toEqual({ page: 1 });
    expect(isFiltered(EMPTY_SEL)).toBe(false);
  });

  it("genres and types share the `genres` param; years are a list; the page is passed on", () => {
    const sel = {
      genres: ["comedy", "drama"],
      types: ["school"],
      years: ["2024", "2015-2023"],
      order: "name",
    };
    expect(catalogParams(sel, 3, "rating")).toEqual({
      page: 3,
      genres: ["comedy", "drama", "school"],
      years: ["2024", "2015-2023"],
      order: "name",
    });
    expect(isFiltered(sel)).toBe(true);
  });

  it("the default order is stored as «» and never sent", () => {
    const sel = withOrder(EMPTY_SEL, "rating", "rating");
    expect(sel.order).toBe("");
    expect(catalogParams(sel, 1, "rating").order).toBeUndefined();
    expect(catalogParams({ ...EMPTY_SEL, order: "rating" }, 1, "rating").order).toBeUndefined();
    expect(withOrder(EMPTY_SEL, "name", "rating").order).toBe("name");
  });

  it("toggleKey adds and removes", () => {
    expect(toggleKey([], "a")).toEqual(["a"]);
    expect(toggleKey(["a", "b"], "a")).toEqual(["b"]);
  });

  it("chip labels: all / the chosen label / the count; the order shows its name", () => {
    expect(multiLabel(filters.genres, [], "Все")).toBe("Все");
    expect(multiLabel(filters.genres, ["drama"], "Все")).toBe("Драма");
    expect(multiLabel(filters.genres, ["drama", "comedy"], "Все")).toBe("2");
    expect(orderLabel(filters, "")).toBe("По рейтингу");
    expect(orderLabel(filters, "name")).toBe("По алфавиту");
    expect(orderLabel(null, "")).toBe("");
  });
});
