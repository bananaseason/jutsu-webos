// Typed localStorage (ARCHITECTURE §7). Every access is wrapped: storage can throw or be unavailable.
import type { ArtworkInfo, Home, Session } from "../../../shared/types";

export type Quality = "auto" | 1080 | 720 | 480 | 360;
export type VideoMode = "auto" | "direct" | "proxy";

export interface Settings {
  autoplay: boolean;
  skipOpening: boolean;
  skipEnding: boolean;
  quality: Quality;
  videoMode: VideoMode;
  reduceMotion: boolean;
  /** sign-in keyboard: our own on-screen one or the system one (real <input>) */
  keyboard: "own" | "system";
}

export interface Credentials {
  login: string;
  password: string;
}

/** one artwork cache entry: `a` null = no confident match, `t` fetched at, `u` last used (LRU) */
export interface ArtEntry {
  a: ArtworkInfo | null;
  t: number;
  u: number;
}
export type ArtStore = { [slug: string]: ArtEntry };

export const DEFAULT_SETTINGS: Settings = {
  autoplay: true,
  skipOpening: false,
  skipEnding: false,
  quality: "auto",
  videoMode: "auto",
  reduceMotion: false,
  keyboard: "own",
};

const K = {
  session: "jutsu.session",
  cred: "jutsu.cred",
  settings: "jutsu.settings",
  home: "jutsu.cache.home",
  anon: "jutsu.anon",
  art: "jutsu.art.v1",
};

function read<T>(key: string): T | null {
  try {
    const raw = window.localStorage.getItem(key);
    return raw === null ? null : (JSON.parse(raw) as T);
  } catch {
    return null;
  }
}

function write(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* quota / private mode: nothing to do */
  }
}

function remove(key: string): void {
  try {
    window.localStorage.removeItem(key);
  } catch {
    /* ignore */
  }
}

type Listener = (s: Settings) => void;
const listeners: Listener[] = [];
/** bumped by clearAll(): service replies that were already in flight must not write the old session back */
let generation = 0;

export const storage = {
  generation(): number {
    return generation;
  },
  getSession(): Session | null {
    return read<Session>(K.session);
  },
  setSession(s: Session | null): void {
    if (s) write(K.session, s);
    else remove(K.session);
  },
  getCred(): Credentials | null {
    return read<Credentials>(K.cred);
  },
  setCred(c: Credentials | null): void {
    if (c) write(K.cred, c);
    else remove(K.cred);
  },
  getSettings(): Settings {
    const saved = read<Partial<Settings>>(K.settings) || {};
    const out: Settings = { ...DEFAULT_SETTINGS };
    const keys = Object.keys(DEFAULT_SETTINGS) as Array<keyof Settings>;
    for (const k of keys) {
      if (saved[k] !== undefined && (k === "quality" || typeof saved[k] === typeof DEFAULT_SETTINGS[k])) {
        (out as unknown as Record<string, unknown>)[k] = saved[k];
      }
    }
    if (out.quality !== "auto" && [1080, 720, 480, 360].indexOf(out.quality as number) < 0)
      out.quality = "auto";
    if (["auto", "direct", "proxy"].indexOf(out.videoMode) < 0) out.videoMode = "auto";
    return out;
  },
  setSettings(patch: Partial<Settings>): Settings {
    const next = { ...storage.getSettings(), ...patch };
    write(K.settings, next);
    for (const l of listeners.slice()) l(next);
    return next;
  },
  subscribeSettings(fn: Listener): () => void {
    listeners.push(fn);
    return () => {
      const i = listeners.indexOf(fn);
      if (i >= 0) listeners.splice(i, 1);
    };
  },
  getHomeCache(): Home | null {
    return read<Home>(K.home);
  },
  setHomeCache(h: Home | null): void {
    if (h) write(K.home, h);
    else remove(K.home);
  },
  getArt(): ArtStore | null {
    const v = read<ArtStore>(K.art);
    return v && typeof v === "object" ? v : null;
  },
  setArt(a: ArtStore | null): void {
    if (a) write(K.art, a);
    else remove(K.art);
  },
  /** the user chose «Смотреть без входа» */
  getAnon(): boolean {
    return read<boolean>(K.anon) === true;
  },
  setAnon(v: boolean): void {
    if (v) write(K.anon, true);
    else remove(K.anon);
  },
  /** signed in = a stored session that carries a login name */
  isSignedIn(): boolean {
    const s = storage.getSession();
    return !!(s && s.login);
  },
  /** sign out: removes every jutsu.* key */
  clearAll(): void {
    generation++;
    try {
      const keys: string[] = [];
      for (let i = 0; i < window.localStorage.length; i++) {
        const k = window.localStorage.key(i);
        if (k && k.indexOf("jutsu.") === 0) keys.push(k);
      }
      for (const k of keys) window.localStorage.removeItem(k);
    } catch {
      /* ignore */
    }
    for (const l of listeners.slice()) l(storage.getSettings());
  },
};
