// 127.0.0.1 stream proxy: <video src="http://127.0.0.1:PORT/v/<token>"> → the signed upstream URL fetched with the
// User-Agent the episode page was fetched with (the signature is bound to it). Range passes through.
import * as crypto from "crypto";
import * as http from "http";
import { parse as parseUrl } from "url";
import { fetchStream } from "./http";
import type { AbortHandle, StreamResponse } from "./http";

const PASS_HEADERS = [
  "content-type",
  "content-length",
  "content-range",
  "accept-ranges",
  "etag",
  "last-modified",
];

interface Entry {
  url: string;
  ua: string;
  expires: number;
}

/** The only upstreams a stream may come from: http(s) on yandexwebcache.org and jut.su (and their subdomains),
 * default port, no credentials in the URL. */
export function isAllowedUpstream(url: string): boolean {
  const u = parseUrl(url);
  if (u.protocol !== "https:" && u.protocol !== "http:") return false;
  if (!u.hostname || u.auth || u.port) return false;
  return /(^|\.)(yandexwebcache\.org|jut\.su)$/i.test(u.hostname);
}

export interface ProxyOptions {
  ttlMs?: number; // default 6 h
  now?: () => number;
  timeoutMs?: number; // upstream connect + response-header timeout, default 30 s (the streamed body has none)
  /** upstream filter, applied to every hop of a redirect chain; default isAllowedUpstream */
  allowUrl?: (url: string) => boolean;
  fetch?: typeof fetchStream;
  referer?: string;
}

/** For yandexwebcache the plain-http form works too and costs the TV less CPU: try it first, https second. */
export function upstreamCandidates(url: string): string[] {
  const u = parseUrl(url);
  if (u.protocol === "https:" && u.hostname && /(^|\.)yandexwebcache\.org$/i.test(u.hostname)) {
    return ["http:" + url.slice(6), url];
  }
  return [url];
}

export class StreamProxy {
  private server: http.Server | null = null;
  private starting: Promise<number> | null = null;
  private entries: { [token: string]: Entry } = {};
  private ttl: number;
  private now: () => number;
  private timeoutMs: number;
  private fetch: typeof fetchStream;
  private referer: string;
  private allowUrl: (url: string) => boolean;

  constructor(opts: ProxyOptions = {}) {
    this.ttl = opts.ttlMs === undefined ? 6 * 3600 * 1000 : opts.ttlMs;
    this.now = opts.now || Date.now;
    this.timeoutMs = opts.timeoutMs || 30000;
    this.fetch = opts.fetch || fetchStream;
    this.referer = opts.referer || "https://jut.su/";
    this.allowUrl = opts.allowUrl || isAllowedUpstream;
  }

  register(url: string, ua: string): string {
    if (!this.allowUrl(url)) throw new Error("upstream host not allowed");
    this.purge();
    const token = crypto.randomBytes(12).toString("hex");
    this.entries[token] = { url, ua, expires: this.now() + this.ttl };
    return token;
  }

  private purge(): void {
    const t = this.now();
    Object.keys(this.entries).forEach((k) => {
      if (this.entries[k].expires <= t) delete this.entries[k];
    });
  }

  private lookup(token: string): Entry | undefined {
    const e = this.entries[token];
    if (!e) return undefined;
    if (e.expires <= this.now()) {
      delete this.entries[token];
      return undefined;
    }
    return e;
  }

  /** starts the server on first use; resolves with the port */
  start(): Promise<number> {
    if (this.starting) return this.starting;
    this.starting = new Promise<number>((resolve, reject) => {
      const server = http.createServer((req, res) => this.handle(req, res));
      server.on("error", (e) => {
        this.starting = null;
        reject(e);
      });
      server.listen(0, "127.0.0.1", () => {
        this.server = server;
        resolve((server.address() as { port: number }).port);
      });
    });
    return this.starting;
  }

  async urlFor(url: string, ua: string): Promise<string> {
    const port = await this.start();
    return "http://127.0.0.1:" + port + "/v/" + this.register(url, ua);
  }

  close(): Promise<void> {
    const server = this.server;
    this.server = null;
    this.starting = null;
    this.entries = {};
    return new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve()));
  }

  /** request listener; also mounted by the dev server under /v/ */
  handle(req: http.IncomingMessage, res: http.ServerResponse): void {
    const method = req.method || "GET";
    const m = /^\/v\/([A-Za-z0-9_-]+)(?:\.[A-Za-z0-9]+)?(?:\?.*)?$/.exec(req.url || "");
    if ((method !== "GET" && method !== "HEAD") || !m) {
      res.writeHead(method === "GET" || method === "HEAD" ? 404 : 405);
      res.end();
      return;
    }
    const entry = this.lookup(m[1]);
    if (!entry) {
      res.writeHead(404);
      res.end();
      return;
    }
    const headers: { [k: string]: string } = {
      "User-Agent": entry.ua,
      Referer: this.referer,
      Accept: "*/*",
      "Accept-Encoding": "identity",
    };
    const range = req.headers["range"];
    if (typeof range === "string") headers["Range"] = range;

    const handle: AbortHandle = { abort: () => undefined };
    let upstream: StreamResponse | null = null;
    let gone = false;
    res.on("close", () => {
      gone = true;
      if (upstream) upstream.stream.destroy();
      else handle.abort();
    });

    const run = async (): Promise<void> => {
      const urls = upstreamCandidates(entry.url);
      let failure: Error | null = null;
      for (let i = 0; i < urls.length && !gone; i++) {
        try {
          const r = await this.fetch({
            method,
            url: urls[i],
            headers,
            timeoutMs: this.timeoutMs,
            handle,
            allowUrl: this.allowUrl,
          });
          if (r.status >= 400 && i < urls.length - 1) {
            r.stream.resume();
            continue;
          }
          upstream = r;
          break;
        } catch (e) {
          failure = e as Error;
        }
      }
      if (gone) {
        if (upstream) (upstream as StreamResponse).stream.destroy();
        return;
      }
      if (!upstream) {
        console.log("proxy: upstream failed: " + (failure && failure.message));
        res.writeHead(502);
        res.end();
        return;
      }
      const up: StreamResponse = upstream;
      const out: { [k: string]: string } = {};
      PASS_HEADERS.forEach((h) => {
        const v = up.headers[h];
        if (typeof v === "string") out[h] = v;
      });
      res.writeHead(up.status, out);
      if (method === "HEAD") {
        up.stream.destroy();
        res.end();
        return;
      }
      up.stream.on("error", () => res.destroy());
      up.stream.on("aborted", () => res.destroy());
      up.stream.pipe(res);
    };
    run().then(undefined, (e: Error) => {
      console.log("proxy: " + (e && e.message));
      if (!res.headersSent) res.writeHead(502);
      res.end();
    });
  }
}
