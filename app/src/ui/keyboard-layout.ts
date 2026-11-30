// Pure layout of the on-screen keyboard (UX §3.1): 12 columns of 80 px.
export type Lang = "ru" | "en";
export type KeyAction = "backspace" | "lang" | "shift" | "space" | "mic" | "submit";

export interface KeySpec {
  /** legend */
  label: string;
  /** text typed by the key (letters before shift) */
  value?: string;
  /** width in columns */
  w: number;
  action?: KeyAction;
}

export interface LayoutOptions {
  lang: Lang;
  /** one-shot upper case, EN only */
  shift: boolean;
  variant: "signin" | "search";
  mic: boolean;
  submitLabel: string;
  spaceLabel: string;
  langLabel: string;
}

export const COLUMNS = 12;

const RU = ["ЙЦУКЕНГШЩЗХЪ", "ФЫВАПРОЛДЖЭЁ", "ЯЧСМИТЬБЮ"];
const EN = ["QWERTYUIOP", "ASDFGHJKL", "ZXCVBNM"];

function chars(s: string, shift: boolean, upperLegend: boolean): KeySpec[] {
  return s.split("").map((c) => ({
    label: shift || upperLegend ? c.toUpperCase() : c.toLowerCase(),
    value: shift ? c.toUpperCase() : c.toLowerCase(),
    w: 1,
  }));
}

function sym(c: string): KeySpec {
  return { label: c, value: c, w: 1 };
}

export function layoutRows(o: LayoutOptions): KeySpec[][] {
  const digits: KeySpec[] = "1234567890".split("").map(sym);
  digits.push({ label: "⌫", w: 2, action: "backspace" });
  const third = o.variant === "signin" ? "@" : "_";
  let r1: KeySpec[];
  let r2: KeySpec[];
  let r3: KeySpec[];
  if (o.lang === "ru") {
    r1 = chars(RU[0], false, true);
    r2 = chars(RU[1], false, true);
    r3 = chars(RU[2], false, true).concat([sym("."), sym("-"), sym(third)]);
  } else {
    r1 = chars(EN[0], o.shift, false).concat([sym("-"), sym("_")]);
    r2 = chars(EN[1], o.shift, false).concat([sym("@"), sym("."), sym(",")]);
    r3 = chars(EN[2], o.shift, false).concat([
      { label: ".com", value: ".com", w: 3 },
      { label: ".ru", value: ".ru", w: 2 },
    ]);
  }
  const bottom: KeySpec[] = [{ label: o.langLabel, w: 2, action: "lang" }];
  if (o.lang === "en") bottom.push({ label: "⇧", w: 1, action: "shift" });
  const tail: KeySpec[] = [];
  if (o.mic) tail.push({ label: "mic", w: 1, action: "mic" });
  tail.push({ label: o.submitLabel, w: 3, action: "submit" });
  let used = 0;
  for (const k of bottom.concat(tail)) used += k.w;
  bottom.push({ label: o.spaceLabel, value: " ", w: COLUMNS - used, action: "space" });
  return [digits, r1, r2, r3, bottom.concat(tail)];
}

export function rowWidth(row: KeySpec[]): number {
  let n = 0;
  for (const k of row) n += k.w;
  return n;
}
