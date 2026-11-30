import { describe, expect, it } from "vitest";
import { COLUMNS, layoutRows, rowWidth } from "../../app/src/ui/keyboard-layout";
import type { LayoutOptions } from "../../app/src/ui/keyboard-layout";

const base: LayoutOptions = {
  lang: "ru",
  shift: false,
  variant: "signin",
  mic: false,
  submitLabel: "Войти",
  spaceLabel: "пробел",
  langLabel: "RU/EN",
};

describe("keyboard layout", () => {
  it("every row is exactly 12 columns wide, for every variant", () => {
    for (const lang of ["ru", "en"] as const)
      for (const shift of [false, true])
        for (const variant of ["signin", "search"] as const)
          for (const mic of [false, true]) {
            const rows = layoutRows({ ...base, lang, shift, variant, mic });
            expect(rows.length).toBe(5);
            for (const row of rows) expect(rowWidth(row)).toBe(COLUMNS);
          }
  });

  it("RU rows match the UX layout and type lower case", () => {
    const rows = layoutRows(base);
    expect(
      rows[1]
        .slice(0, 12)
        .map((k) => k.label)
        .join(""),
    ).toBe("ЙЦУКЕНГШЩЗХЪ");
    expect(rows[2].map((k) => k.label).join("")).toBe("ФЫВАПРОЛДЖЭЁ");
    expect(
      rows[3]
        .slice(0, 9)
        .map((k) => k.label)
        .join(""),
    ).toBe("ЯЧСМИТЬБЮ");
    expect(rows[1][0].value).toBe("й");
  });

  it("the third symbol differs between sign-in (@) and search (_)", () => {
    expect(layoutRows(base)[3][11].value).toBe("@");
    expect(layoutRows({ ...base, variant: "search" })[3][11].value).toBe("_");
  });

  it("EN has shift (one-shot upper case) and the .com key; RU has no shift key", () => {
    const en = layoutRows({ ...base, lang: "en" });
    expect(en[1][0].value).toBe("q");
    expect(en[4].some((k) => k.action === "shift")).toBe(true);
    expect(en[3].some((k) => k.value === ".com")).toBe(true);
    expect(layoutRows({ ...base, lang: "en", shift: true })[1][0].value).toBe("Q");
    expect(layoutRows(base)[4].some((k) => k.action === "shift")).toBe(false);
  });

  it("mic key only when asked; submit and space always present", () => {
    expect(layoutRows(base)[4].some((k) => k.action === "mic")).toBe(false);
    const withMic = layoutRows({ ...base, mic: true })[4];
    expect(withMic.some((k) => k.action === "mic")).toBe(true);
    expect(withMic.some((k) => k.action === "submit" && k.label === "Войти")).toBe(true);
    expect(withMic.some((k) => k.action === "space" && k.value === " ")).toBe(true);
  });
});
