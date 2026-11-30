// Cookie jar over the shared `Session.cookies` (RFC 6265, the parts a single-site client needs).
import { parse as parseUrl } from "url";
import type { Cookie } from "../../../shared/types";

export interface ParsedSetCookie {
  name: string;
  value: string;
  domain?: string; // as sent, without the leading dot, lower-case
  path?: string;
  expires?: number; // unix seconds
  maxAge?: number;
}

export function parseSetCookie(header: string): ParsedSetCookie | null {
  const parts = header.split(";");
  const first = parts[0];
  const eq = first.indexOf("=");
  if (eq <= 0) return null;
  const name = first.slice(0, eq).trim();
  if (!name) return null;
  const out: ParsedSetCookie = { name, value: first.slice(eq + 1).trim() };
  for (let i = 1; i < parts.length; i++) {
    const seg = parts[i];
    const e = seg.indexOf("=");
    const key = (e < 0 ? seg : seg.slice(0, e)).trim().toLowerCase();
    const val = e < 0 ? "" : seg.slice(e + 1).trim();
    if (key === "domain") {
      const d = val.replace(/^\./, "").toLowerCase();
      if (d) out.domain = d;
    } else if (key === "path") {
      if (val.charAt(0) === "/") out.path = val;
    } else if (key === "expires") {
      const t = Date.parse(val.replace(/-(\w{3})-/, " $1 "));
      if (!isNaN(t)) out.expires = Math.floor(t / 1000);
    } else if (key === "max-age") {
      if (/^-?\d+$/.test(val)) out.maxAge = parseInt(val, 10);
    }
  }
  return out;
}

function defaultPath(urlPath: string): string {
  if (!urlPath || urlPath.charAt(0) !== "/") return "/";
  const i = urlPath.lastIndexOf("/");
  return i <= 0 ? "/" : urlPath.slice(0, i);
}

function hostOf(url: string): string {
  return (parseUrl(url).hostname || "").toLowerCase();
}

function domainMatches(host: string, cookieDomain: string): boolean {
  const d = cookieDomain.toLowerCase();
  if (d.charAt(0) === ".") {
    const bare = d.slice(1);
    return host === bare || (host.length > bare.length && host.slice(-bare.length - 1) === "." + bare);
  }
  return host === d;
}

function pathMatches(reqPath: string, cookiePath: string): boolean {
  if (reqPath === cookiePath) return true;
  if (reqPath.indexOf(cookiePath) !== 0) return false;
  return cookiePath.charAt(cookiePath.length - 1) === "/" || reqPath.charAt(cookiePath.length) === "/";
}

export class CookieJar {
  private cookies: Cookie[];

  constructor(
    cookies: Cookie[] = [],
    private now: () => number = Date.now,
  ) {
    this.cookies = cookies.map((c) => ({ ...c }));
    this.purge();
  }

  private purge(): void {
    const t = Math.floor(this.now() / 1000);
    this.cookies = this.cookies.filter((c) => c.expires === undefined || c.expires > t);
  }

  private remove(name: string, domain: string, path: string): void {
    this.cookies = this.cookies.filter((c) => !(c.name === name && c.domain === domain && c.path === path));
  }

  /** Store the cookies of Set-Cookie headers received for `requestUrl`. */
  store(setCookies: string[] | undefined, requestUrl: string): void {
    if (!setCookies) return;
    const u = parseUrl(requestUrl);
    const host = hostOf(requestUrl);
    const nowS = Math.floor(this.now() / 1000);
    for (const raw of setCookies) {
      const p = parseSetCookie(raw);
      if (!p) continue;
      let domain: string;
      if (p.domain) {
        if (!domainMatches(host, "." + p.domain)) continue; // a foreign Domain is ignored
        domain = "." + p.domain;
      } else domain = host; // host-only
      const path = p.path || defaultPath(u.pathname || "/");
      let expires: number | undefined;
      if (p.maxAge !== undefined) expires = nowS + p.maxAge;
      else if (p.expires !== undefined) expires = p.expires;
      this.remove(p.name, domain, path);
      if (expires !== undefined && expires <= nowS) continue; // deletion
      const c: Cookie = { name: p.name, value: p.value, domain, path };
      if (expires !== undefined) c.expires = expires;
      this.cookies.push(c);
    }
  }

  /** `Cookie:` header value for a request URL, or "" when nothing matches. */
  header(url: string): string {
    this.purge();
    const u = parseUrl(url);
    const host = hostOf(url);
    const path = u.pathname || "/";
    return this.cookies
      .filter((c) => domainMatches(host, c.domain) && pathMatches(path, c.path))
      .sort((a, b) => b.path.length - a.path.length)
      .map((c) => c.name + "=" + c.value)
      .join("; ");
  }

  get(name: string): string | undefined {
    this.purge();
    for (const c of this.cookies) if (c.name === name) return c.value;
    return undefined;
  }

  /** snapshot for `Session.cookies` (session cookies are kept: the app stores the jar between runs) */
  toCookies(): Cookie[] {
    this.purge();
    return this.cookies.map((c) => ({ ...c }));
  }
}
