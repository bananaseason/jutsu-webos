import { readFileSync } from "node:fs";
import { join } from "node:path";

const DIR = join(__dirname, "..", "..", "fixtures", "site");

/** A committed fixture (UTF-8 text; the live pages are windows-1251, decoded by the HTTP layer). */
export function fixture(name: string): string {
  return readFileSync(join(DIR, name), "utf8");
}
