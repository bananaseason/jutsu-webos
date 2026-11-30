// Import first in every app test: jsdom at about:blank has no localStorage, and esbuild's `define` globals
// (__DEV__, __APP_VERSION__) do not exist under vitest unless the config defines them.
const g = globalThis as unknown as Record<string, unknown>;
if (typeof g.__DEV__ === "undefined") g.__DEV__ = false;
if (typeof g.__APP_VERSION__ === "undefined") g.__APP_VERSION__ = "0.0.0-test";

function hasStorage(): boolean {
  try {
    return typeof window.localStorage !== "undefined" && window.localStorage !== null;
  } catch {
    return false;
  }
}

if (!hasStorage()) {
  const data = new Map<string, string>();
  const mock = {
    get length() {
      return data.size;
    },
    key: (i: number) => Array.from(data.keys())[i] ?? null,
    getItem: (k: string) => (data.has(k) ? (data.get(k) as string) : null),
    setItem: (k: string, v: string) => void data.set(k, String(v)),
    removeItem: (k: string) => void data.delete(k),
    clear: () => data.clear(),
  };
  Object.defineProperty(window, "localStorage", { value: mock, configurable: true });
}

export {};
