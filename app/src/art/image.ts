// Loads an artwork image with a setting-free fallback: the TV's Chromium 53 may not trust the certificate chain of
// s4.anilist.co / media.kitsu.*, so an <img> error for such a URL is retried once through the service's loopback
// image proxy (`proxyUrl` → http://127.0.0.1:PORT/img?u=…). What worked is remembered, per URL and per host.
import { call } from "../platform/bridge";

const PROXIED_HOSTS = ["s4.anilist.co", "img.anili.st", "media.kitsu.app", "media.kitsu.io"];

function hostOf(url: string): string {
  const m = /^https:\/\/([^/:?#]+)(?:[:/?#]|$)/i.exec(url);
  return m ? m[1].toLowerCase() : "";
}

/** an https image of the artwork hosts: the only kind the service proxy serves */
export function proxiable(url: string): boolean {
  return PROXIED_HOSTS.indexOf(hostOf(url)) >= 0;
}

let working: { [url: string]: string } = {};
let failed: { [url: string]: boolean } = {};
let pending: { [url: string]: Promise<string | null> } = {};
/** hosts whose direct https load failed while the proxy worked: next time the proxy goes first */
let viaProxy: { [host: string]: boolean } = {};
let proxyBase: string | null = null;
/** counters for tests / the log */
export const stats = { direct: 0, proxied: 0 };

function probe(src: string): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    const img = new Image();
    img.onload = () => resolve(true);
    img.onerror = () => resolve(false);
    img.src = src;
  });
}

async function proxyUrl(url: string, fresh: boolean): Promise<string | null> {
  if (proxyBase && !fresh) return proxyBase + encodeURIComponent(url);
  try {
    const r = await call("proxyUrl", { url });
    const i = r.url.indexOf("?u=");
    proxyBase = i > 0 ? r.url.slice(0, i + 3) : null;
    return r.url;
  } catch {
    return null;
  }
}

/** loads through the proxy; a stale proxy address (the service restarted on another port) is renewed once */
async function viaProxyLoad(url: string): Promise<string | null> {
  let src = await proxyUrl(url, false);
  if (src && (await probe(src))) return src;
  if (proxyBase) {
    proxyBase = null;
    src = await proxyUrl(url, true);
    if (src && (await probe(src))) return src;
  }
  return null;
}

async function load(url: string): Promise<string | null> {
  const host = hostOf(url);
  const canProxy = proxiable(url);
  if (canProxy && viaProxy[host]) {
    const p = await viaProxyLoad(url);
    if (p) {
      stats.proxied++;
      return p;
    }
  }
  if (await probe(url)) {
    stats.direct++;
    return url;
  }
  if (!canProxy || viaProxy[host]) return null;
  const p = await viaProxyLoad(url);
  if (p) {
    viaProxy[host] = true;
    stats.proxied++;
  }
  return p;
}

/** Resolves with a URL the page can show (the original or a proxied one), null when neither loads. Never rejects. */
export function resolveImage(url: string): Promise<string | null> {
  if (working[url]) return Promise.resolve(working[url]);
  if (failed[url]) return Promise.resolve(null);
  if (!pending[url]) {
    pending[url] = load(url).then((src) => {
      delete pending[url];
      if (src) working[url] = src;
      else failed[url] = true;
      return src;
    });
  }
  return pending[url];
}

/** already known to work (no flash when a tile re-mounts) */
export function knownImage(url: string): string | undefined {
  return working[url];
}

/** tests */
export function resetImages(): void {
  working = {};
  failed = {};
  pending = {};
  viaProxy = {};
  proxyBase = null;
  stats.direct = 0;
  stats.proxied = 0;
}
