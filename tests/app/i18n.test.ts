import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { plural, pluralIndex, ru, t } from "../../app/src/i18n/ru";

describe("i18n", () => {
  it("has every key of the UX microcopy table with the same text", () => {
    const md = readFileSync("docs/UX.md", "utf8");
    const section = md.slice(md.indexOf("## 5. Microcopy"), md.indexOf("## 6. Accessibility"));
    let checked = 0;
    for (const line of section.split("\n")) {
      const m = /^\|\s*([^|]+?)\s*\|\s*([^|]+?)\s*\|$/.exec(line);
      if (!m || m[1].indexOf("`") < 0) continue;
      const keys = m[1].split("/").map((k) => k.replace(/`/g, "").trim());
      const texts = m[2].split(" / ");
      keys.forEach((key, i) => {
        if (key.indexOf(".") < 0 && !/^[a-z]+\.[a-z_.]+$/.test(key)) return;
        expect(Object.keys(ru), "missing key " + key).toContain(key);
        if (keys.length === texts.length && texts[i].indexOf("(") < 0) {
          expect((ru as Record<string, string>)[key]).toBe(texts[i].trim());
        }
        checked++;
      });
    }
    expect(checked).toBeGreaterThan(100);
  });

  it("substitutes placeholders", () => {
    expect(t("home.left", { n: 14 })).toBe("Осталось 14 мин");
    expect(t("player.resumed", { t: "14:08" })).toBe("Продолжаем с 14:08");
    expect(t("anime.continue", { e: 7 })).toBe("Продолжить · серия 7");
  });

  it("Russian plural forms", () => {
    const f = (n: number) => plural("plural.episode", n);
    expect([1, 2, 5, 11, 12, 21, 22, 25, 100, 101, 111, 112].map(f)).toEqual([
      "серия",
      "серии",
      "серий",
      "серий",
      "серий",
      "серия",
      "серии",
      "серий",
      "серий",
      "серия",
      "серий",
      "серий",
    ]);
    expect(pluralIndex(0)).toBe(2);
  });
});
