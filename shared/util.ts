// Small helpers for the ES2016 world of webOS 4.x (Chromium 53, Node 8): no Object.entries, padStart, flat, ...

export function entries<T>(obj: Record<string, T>): Array<[string, T]> {
  return Object.keys(obj).map((k) => [k, obj[k]] as [string, T]);
}

export function values<T>(obj: Record<string, T>): T[] {
  return Object.keys(obj).map((k) => obj[k]);
}

export function fromEntries<T>(pairs: Array<[string, T]>): Record<string, T> {
  const out: Record<string, T> = {};
  for (const [k, v] of pairs) out[k] = v;
  return out;
}

export function pad2(n: number): string {
  const s = String(Math.floor(Math.abs(n)));
  return s.length < 2 ? "0" + s : s;
}

/** 83 → "1:23", 3723 → "1:02:03" */
export function formatTime(totalS: number): string {
  const s = Math.max(0, Math.floor(totalS || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return h > 0 ? `${h}:${pad2(m)}:${pad2(sec)}` : `${m}:${pad2(sec)}`;
}

export function flatten<T>(lists: T[][]): T[] {
  const out: T[] = [];
  for (const l of lists) for (const x of l) out.push(x);
  return out;
}

export function clamp(x: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, x));
}

/** all matches of a global regex (String#matchAll is ES2020) */
export function matchAll(re: RegExp, text: string): RegExpExecArray[] {
  const flags = re.flags.indexOf("g") >= 0 ? re.flags : re.flags + "g";
  const g = new RegExp(re.source, flags);
  const out: RegExpExecArray[] = [];
  let m: RegExpExecArray | null;
  while ((m = g.exec(text)) !== null) {
    out.push(m);
    if (m[0] === "") g.lastIndex++;
  }
  return out;
}

/** Promise#finally is ES2018 */
export function always<T>(p: Promise<T>, fn: () => void): Promise<T> {
  return p.then(
    (v) => {
      fn();
      return v;
    },
    (e) => {
      fn();
      throw e;
    },
  );
}
