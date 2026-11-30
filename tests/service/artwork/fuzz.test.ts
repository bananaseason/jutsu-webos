import { readFileSync } from "fs";
import { join } from "path";
import { describe, expect, it } from "vitest";
import { partialRatio, ratio, tokenSetRatio, wratio } from "../../../service/src/artwork/fuzz";

interface Row {
  a: string;
  b: string;
  ratio: number;
  w: number;
  ts: number;
  p: number;
}
// values produced by rapidfuzz 3.14 (the library the Python original uses) on the already normalised strings
const rows = JSON.parse(
  readFileSync(join(__dirname, "../../fixtures/artwork/rapidfuzz.json"), "utf8"),
) as Row[];

describe("fuzz port matches rapidfuzz", () => {
  rows.forEach((r) => {
    it(r.a + " ~ " + r.b, () => {
      expect(ratio(r.a, r.b)).toBeCloseTo(r.ratio, 6);
      expect(tokenSetRatio(r.a, r.b)).toBeCloseTo(r.ts, 6);
      expect(partialRatio(r.a, r.b)).toBeCloseTo(r.p, 6);
      expect(wratio(r.a, r.b)).toBeCloseTo(r.w, 6);
    });
  });
});
