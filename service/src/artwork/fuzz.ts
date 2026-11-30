// Port of the rapidfuzz scorers the artwork matcher uses (fuzz.ratio, fuzz.WRatio) on already normalised strings.
// ratio = normalised Indel similarity (2 * LCS / (len a + len b) * 100); WRatio picks the best of ratio, token
// sort / set ratios and the partial variants, scaled like rapidfuzz 3.x does. Pure ES5-safe code (no Set/Map).

function lcsLength(a: string, b: string): number {
  if (!a.length || !b.length) return 0;
  let prev: number[] = [];
  let cur: number[] = [];
  for (let j = 0; j <= b.length; j++) prev.push(0);
  for (let i = 1; i <= a.length; i++) {
    cur = [0];
    const ca = a.charCodeAt(i - 1);
    for (let j = 1; j <= b.length; j++) {
      cur.push(ca === b.charCodeAt(j - 1) ? prev[j - 1] + 1 : Math.max(prev[j], cur[j - 1]));
    }
    prev = cur;
  }
  return prev[b.length];
}

/** 0..100 */
export function ratio(a: string, b: string): number {
  const total = a.length + b.length;
  if (total === 0) return 100;
  return (200 * lcsLength(a, b)) / total;
}

function sortedTokens(s: string): string[] {
  return s.split(/\s+/).filter(Boolean).sort();
}

function unique(tokens: string[]): string[] {
  const seen: { [k: string]: boolean } = {};
  const out: string[] = [];
  tokens.forEach((t) => {
    if (!Object.prototype.hasOwnProperty.call(seen, t)) {
      seen[t] = true;
      out.push(t);
    }
  });
  return out;
}

export function tokenSortRatio(a: string, b: string): number {
  return ratio(sortedTokens(a).join(" "), sortedTokens(b).join(" "));
}

function setParts(a: string, b: string): { sect: string[]; diffAB: string[]; diffBA: string[] } {
  const ta = unique(sortedTokens(a));
  const tb = unique(sortedTokens(b));
  const inB: { [k: string]: boolean } = {};
  tb.forEach((t) => (inB[t] = true));
  const inA: { [k: string]: boolean } = {};
  ta.forEach((t) => (inA[t] = true));
  return {
    sect: ta.filter((t) => inB[t] === true),
    diffAB: ta.filter((t) => inB[t] !== true),
    diffBA: tb.filter((t) => inA[t] !== true),
  };
}

export function tokenSetRatio(a: string, b: string): number {
  const ta = unique(sortedTokens(a));
  const tb = unique(sortedTokens(b));
  if (!ta.length || !tb.length) return 0;
  const { sect, diffAB, diffBA } = setParts(a, b);
  if (sect.length && (!diffAB.length || !diffBA.length)) return 100;
  const s = sect.join(" ");
  const ab = diffAB.join(" ");
  const ba = diffBA.join(" ");
  const sa = (s + " " + ab).trim();
  const sb = (s + " " + ba).trim();
  return Math.max(ratio(ab, ba), ratio(s, sa), ratio(s, sb), ratio(sa, sb));
}

/** the shorter string against every same-length window of the longer one (edge windows truncated) */
export function partialRatio(a: string, b: string): number {
  if (!a.length || !b.length) return a.length === b.length ? 100 : 0;
  let s = a;
  let l = b;
  if (s.length > l.length) {
    s = b;
    l = a;
  }
  if (l.indexOf(s) >= 0) return 100;
  let best = 0;
  const n = s.length;
  const consider = (w: string): void => {
    const r = ratio(s, w);
    if (r > best) best = r;
  };
  for (let i = 1; i < n && i <= l.length; i++) consider(l.slice(0, i));
  for (let i = 0; i + n <= l.length; i++) consider(l.slice(i, i + n));
  for (let i = 1; i < n && i <= l.length; i++) consider(l.slice(l.length - i));
  return best;
}

function partialTokenSort(a: string, b: string): number {
  return partialRatio(sortedTokens(a).join(" "), sortedTokens(b).join(" "));
}

function partialTokenSet(a: string, b: string): number {
  const { sect, diffAB, diffBA } = setParts(a, b);
  if (sect.length) return 100;
  return partialRatio(diffAB.join(" "), diffBA.join(" "));
}

export function wratio(a: string, b: string): number {
  if (!a.length || !b.length) return 0;
  const lenRatio = Math.max(a.length, b.length) / Math.min(a.length, b.length);
  let end = ratio(a, b);
  if (lenRatio < 1.5) {
    end = Math.max(end, Math.max(tokenSortRatio(a, b), tokenSetRatio(a, b)) * 0.95);
  } else {
    const partialScale = lenRatio <= 8 ? 0.9 : 0.6;
    end = Math.max(end, partialRatio(a, b) * partialScale);
    end = Math.max(end, Math.max(partialTokenSort(a, b), partialTokenSet(a, b)) * 0.95 * partialScale);
  }
  return end;
}
