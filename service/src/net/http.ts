// Minimal HTTP client over node's http/https (Node 8 compatible): redirects with cookies on every hop, gzip/deflate,
// timeouts, optional extra CA (see setCaBundleFile).
import * as fs from "fs";
import * as http from "http";
import * as https from "https";
import { parse as parseUrl, resolve as resolveUrl } from "url";
import * as zlib from "zlib";
import { bufferFrom } from "./compat";

export type HttpErrorCode = "timeout" | "network" | "redirect" | "too_large" | "bad_url" | "aborted";

export class HttpError extends Error {
  code: HttpErrorCode;
  /** worth another try (network blip, timeout) */
  retryable: boolean;
  /** node's errno / OpenSSL code, e.g. ECONNRESET, CERT_HAS_EXPIRED */
  errno?: string;

  constructor(code: HttpErrorCode, message: string, opts: { retryable?: boolean; errno?: string } = {}) {
    super(message);
    this.name = "HttpError";
    this.code = code;
    this.retryable = !!opts.retryable;
    this.errno = opts.errno;
    Object.setPrototypeOf(this, HttpError.prototype);
  }
}

export interface CookieHook {
  header(url: string): string;
  store(setCookies: string[] | undefined, requestUrl: string): void;
}

export interface AbortHandle {
  abort(err?: Error): void;
}

export type CaOption = string | Buffer | Array<string | Buffer>;

export interface RequestOptions {
  method?: string;
  url: string;
  headers?: { [name: string]: string };
  body?: Buffer | string;
  /** socket inactivity / header timeout per hop; for `request` also the deadline of the whole call. Default 20 s */
  timeoutMs?: number;
  maxRedirects?: number; // default 5
  /** extra trust anchors; REPLACES node's defaults (Node 8 has no tls.rootCertificates), so pass a full bundle */
  ca?: CaOption;
  /** cookies are read from / stored into this on every hop */
  jar?: CookieHook;
  handle?: AbortHandle;
  /** `request` only: refuse bodies bigger than this (default 32 MB) */
  maxBytes?: number;
  /** checked for the first URL and for every redirect hop; false → `bad_url` (the URL itself is never put in the message) */
  allowUrl?: (url: string) => boolean;
  /**
   * `timeoutMs` covers connecting and the response headers only. Once the headers are in, the socket timeout is
   * cleared (a paused <video> leaves the socket idle for minutes) unless this is set: then the body may be idle for
   * this long (non-streamed callers).
   */
  bodyIdleMs?: number;
}

export interface ResponseHeaders {
  [name: string]: string | string[] | undefined;
  "set-cookie"?: string[];
}

export interface StreamResponse {
  status: number;
  headers: ResponseHeaders;
  stream: http.IncomingMessage;
  url: string; // final
  setCookies: string[]; // Set-Cookie of every hop, in order
}

export interface Response {
  status: number;
  headers: ResponseHeaders;
  body: Buffer; // decoded from gzip/deflate
  url: string;
  setCookies: string[];
}

// --- CA bundle -------------------------------------------------------------------------------------------------------
// The TV's Node (0.12 on webOS 4.x) has a frozen root store without Let's Encrypt / GTS roots, so when a bundle file
// is configured (Mozilla's, shipped in service/ca) it is the trust store of every https request (`ca` REPLACES the
// defaults). Without a configured file (desktop dev, tests) node's own store is used.
let caBundleFile: string | undefined;
let caBundle: string[] | undefined;

export function setCaBundleFile(file: string | undefined): void {
  caBundleFile = file;
  caBundle = undefined;
}

/** one PEM per entry: old OpenSSL builds are happier than with one 200 KB string */
export function splitPem(pem: string): string[] {
  return pem.match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g) || [];
}

function loadBundle(): string[] | undefined {
  if (caBundle !== undefined) return caBundle;
  if (!caBundleFile) return undefined;
  try {
    caBundle = splitPem(fs.readFileSync(caBundleFile, "utf8"));
  } catch {
    caBundleFile = undefined;
  }
  return caBundle && caBundle.length ? caBundle : undefined;
}

/** "bundle" when requests are verified against the shipped CA file, else "system" */
export function caMode(): "system" | "bundle" {
  return loadBundle() ? "bundle" : "system";
}

const CERT_ERRORS = [
  "UNABLE_TO_VERIFY_LEAF_SIGNATURE",
  "UNABLE_TO_GET_ISSUER_CERT",
  "UNABLE_TO_GET_ISSUER_CERT_LOCALLY",
  "CERT_HAS_EXPIRED",
  "CERT_NOT_YET_VALID",
  "CERT_UNTRUSTED",
  "SELF_SIGNED_CERT_IN_CHAIN",
  "DEPTH_ZERO_SELF_SIGNED_CERT",
];

// --- core ------------------------------------------------------------------------------------------------------------
function lowerKeys(h: { [k: string]: string } | undefined): { [k: string]: string } {
  const out: { [k: string]: string } = {};
  if (h) Object.keys(h).forEach((k) => (out[k.toLowerCase()] = h[k]));
  return out;
}

function fetchOnce(opts: RequestOptions, ca: CaOption | undefined): Promise<StreamResponse> {
  return new Promise<StreamResponse>((resolve, reject) => {
    const timeoutMs = opts.timeoutMs === undefined ? 20000 : opts.timeoutMs;
    const maxRedirects = opts.maxRedirects === undefined ? 5 : opts.maxRedirects;
    const setCookies: string[] = [];
    let current: http.ClientRequest | null = null;
    let settled = false;
    let aborted: Error | null = null;
    let headersIn = false;
    let bodyRes: http.IncomingMessage | null = null;

    const fail = (e: Error): void => {
      if (settled) return;
      settled = true;
      reject(e);
    };
    if (opts.handle) {
      opts.handle.abort = (err?: Error): void => {
        aborted = err || new HttpError("aborted", "request aborted");
        if (current) current.abort();
        fail(aborted);
      };
    }

    const hop = (url: string, method: string, body: Buffer | undefined, redirects: number): void => {
      if (aborted) return fail(aborted);
      const u = parseUrl(url);
      const secure = u.protocol === "https:";
      if ((!secure && u.protocol !== "http:") || !u.hostname) {
        return fail(new HttpError("bad_url", "unsupported URL scheme"));
      }
      if (opts.allowUrl && !opts.allowUrl(url)) {
        return fail(new HttpError("bad_url", "host not allowed: " + u.hostname));
      }
      const headers = lowerKeys(opts.headers);
      headers["host"] = u.host || u.hostname;
      if (opts.jar) {
        const cookie = opts.jar.header(url);
        if (cookie) headers["cookie"] = cookie;
      }
      if (body) headers["content-length"] = String(body.length);
      const reqOpts: https.RequestOptions = {
        protocol: u.protocol,
        hostname: u.hostname,
        port: u.port || (secure ? 443 : 80),
        path: u.path || "/",
        method,
        headers,
        agent: false,
      };
      if (secure) {
        reqOpts.servername = u.hostname; // SNI (Node 0.12 does not derive it from `hostname`)
        if (ca) reqOpts.ca = ca as string | Buffer | Array<string | Buffer>;
      }
      const req = (secure ? https : http).request(reqOpts, (res) => {
        const sc = res.headers["set-cookie"];
        if (sc && sc.length) {
          sc.forEach((c) => setCookies.push(c));
          if (opts.jar) opts.jar.store(sc, url);
        }
        const status = res.statusCode || 0;
        const loc = res.headers["location"];
        if (status >= 300 && status < 400 && status !== 304 && typeof loc === "string" && loc) {
          res.resume();
          if (redirects >= maxRedirects) return fail(new HttpError("redirect", "too many redirects"));
          const keep = status === 307 || status === 308;
          const next = resolveUrl(url, loc);
          return hop(
            next,
            keep ? method : method === "HEAD" ? "HEAD" : "GET",
            keep ? body : undefined,
            redirects + 1,
          );
        }
        if (settled) {
          res.destroy();
          return;
        }
        settled = true;
        headersIn = true;
        bodyRes = res;
        req.setTimeout(opts.bodyIdleMs || 0); // 0 = no socket timeout for the streamed body
        resolve({ status, headers: res.headers as ResponseHeaders, stream: res, url, setCookies });
      });
      current = req;
      req.setTimeout(timeoutMs, () => {
        if (headersIn) {
          // only reachable with bodyIdleMs: the body went quiet for too long
          if (bodyRes) bodyRes.destroy();
          return;
        }
        req.abort();
        fail(new HttpError("timeout", "timeout after " + timeoutMs + " ms: " + u.host, { retryable: true }));
      });
      req.on("error", (e: NodeJS.ErrnoException) => {
        if (aborted) return fail(aborted);
        const errno = e.code || "";
        const cert = CERT_ERRORS.indexOf(errno) >= 0;
        fail(
          new HttpError("network", "request to " + u.host + " failed: " + (errno || e.message), {
            retryable: !cert,
            errno,
          }),
        );
      });
      if (body) req.write(body);
      req.end();
    };

    const method = (opts.method || "GET").toUpperCase();
    const body =
      opts.body === undefined
        ? undefined
        : Buffer.isBuffer(opts.body)
          ? opts.body
          : bufferFrom(opts.body, "utf8");
    hop(opts.url, method, body && body.length ? body : undefined, 0);
  });
}

/** Opens the response and returns it as a stream (redirects followed, cookies handled). */
export function fetchStream(opts: RequestOptions): Promise<StreamResponse> {
  return fetchOnce(opts, opts.ca || loadBundle());
}

function inflate(encoding: string, body: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const done = (err: Error | null, out?: Buffer): void => (err ? reject(err) : resolve(out as Buffer));
    if (encoding === "gzip" || encoding === "x-gzip") zlib.gunzip(body, done);
    else
      zlib.inflate(body, (err, out) => {
        if (!err) return done(null, out);
        zlib.inflateRaw(body, done); // some servers send raw deflate
      });
  });
}

function collect(res: StreamResponse, maxBytes: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let finished = false;
    const stop = (e: Error | null): void => {
      if (finished) return;
      finished = true;
      if (e) {
        res.stream.destroy();
        reject(e);
      } else resolve(Buffer.concat(chunks, size));
    };
    res.stream.on("data", (c: Buffer) => {
      size += c.length;
      if (size > maxBytes)
        return stop(new HttpError("too_large", "response bigger than " + maxBytes + " bytes"));
      chunks.push(c);
    });
    res.stream.on("end", () => stop(null));
    res.stream.on("error", (e: NodeJS.ErrnoException) =>
      stop(
        new HttpError("network", "response failed: " + (e.code || e.message), {
          retryable: true,
          errno: e.code,
        }),
      ),
    );
    res.stream.on("aborted", () =>
      stop(new HttpError("network", "connection closed early", { retryable: true })),
    );
    res.stream.on("close", () =>
      stop(new HttpError("network", "connection closed early", { retryable: true })),
    );
  });
}

/** Whole response in memory, content-encoding decoded. `timeoutMs` bounds the entire call. */
export async function request(opts: RequestOptions): Promise<Response> {
  const timeoutMs = opts.timeoutMs === undefined ? 20000 : opts.timeoutMs;
  const handle: AbortHandle = opts.handle || { abort: () => undefined };
  const headers = lowerKeys(opts.headers);
  if (!headers["accept-encoding"]) headers["accept-encoding"] = "gzip, deflate";
  const timer = setTimeout(
    () => handle.abort(new HttpError("timeout", "timeout after " + timeoutMs + " ms", { retryable: true })),
    timeoutMs,
  );
  try {
    const res = await fetchStream({
      ...opts,
      headers,
      handle,
      timeoutMs,
      bodyIdleMs: opts.bodyIdleMs || Math.max(timeoutMs, 60000),
    });
    let body = await collect(res, opts.maxBytes === undefined ? 32 * 1024 * 1024 : opts.maxBytes);
    const enc = String(res.headers["content-encoding"] || "").toLowerCase();
    if (body.length && (enc === "gzip" || enc === "x-gzip" || enc === "deflate")) {
      try {
        body = await inflate(enc, body);
      } catch (e) {
        throw new HttpError("network", "bad " + enc + " body: " + (e as Error).message, { retryable: true });
      }
    }
    const h = { ...res.headers };
    delete h["content-encoding"];
    return { status: res.status, headers: h, body, url: res.url, setCookies: res.setCookies };
  } finally {
    clearTimeout(timer);
  }
}
