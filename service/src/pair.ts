// Phone pairing (docs/PRODUCT.md §3.1a): the sign-in screen shows a QR code with http://<TV LAN address>:<port>/p/<code>;
// the phone opens that page, the user types the jut.su login and password there (a phone password manager can
// fill them in), and the TV picks the credentials up with `pairPoll`. Plain HTTP over the home LAN, a one-time code
// valid 5 minutes, credentials only in memory and handed over exactly once. No cloud, no third party.
import * as crypto from "crypto";
import * as http from "http";
import * as os from "os";
import { parse as parseQuery } from "querystring";
import { expiredPage, phonePage } from "./pair-page";

export const PREFERRED_PORT = 47800;
export const CODE_TTL_MS = 5 * 60 * 1000;
/** how long a finished (ok / failed) code stays readable for the phone's status polling */
const RESULT_GRACE_MS = 60 * 1000;
/** the credentials of a «taken» code stay readable this long: a pairPoll reply lost on the way is repeated */
const TAKEN_GRACE_MS = 15 * 1000;
/** the server stays up this long after the last code expired (when nobody called pairStop) */
const IDLE_CLOSE_MS = 5 * 60 * 1000;
const MAX_BODY = 4096;
const MAX_FIELD = 256;
const RATE_LIMIT = 10;
const RATE_WINDOW_MS = 60 * 1000;
const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; // no I L O 0 1
const CODE_LENGTH = 8;

export type PollState = "waiting" | "received" | "expired";
export type PhoneState = "waiting" | "received" | "ok" | "failed" | "expired";

export interface PairInfo {
  url: string;
  code: string;
  expiresAt: number;
}

export interface PairPoll {
  state: PollState;
  login?: string;
  password?: string;
}

export interface PairOptions {
  now?: () => number;
  preferredPort?: number;
  host?: string; // listen address, default 0.0.0.0
  /** LAN address to put into the URL; default: from os.networkInterfaces() */
  address?: () => string | null;
  ttlMs?: number;
}

interface Entry {
  code: string;
  expiresAt: number;
  /** waiting: no credentials yet; submitted: stored for the TV; taken: the TV has them; ok / failed: the TV's verdict */
  phase: "waiting" | "submitted" | "taken" | "ok" | "failed";
  login?: string;
  password?: string;
  message?: string;
  /** when the credentials stop being readable and are wiped (taken: now + TAKEN_GRACE_MS) */
  wipeAt?: number;
  /** the code a failed attempt retries with */
  retry?: string;
  /** a waiting code replaced by a renewed one: a POST to it lands on the newer entry */
  next?: string;
}

interface Iface {
  family: string | number;
  address: string;
  internal: boolean;
}

/** best LAN IPv4 of the machine: wired before Wi-Fi before the rest; never loopback or link-local */
export function pickLanAddress(ifaces: { [name: string]: Iface[] | undefined }): string | null {
  let best: string | null = null;
  let bestScore = 99;
  Object.keys(ifaces).forEach((name) => {
    const list = ifaces[name] || [];
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      const v4 = a.family === "IPv4" || a.family === 4;
      if (!v4 || a.internal || /^169\.254\./.test(a.address) || /^127\./.test(a.address)) continue;
      const score = /^(eth|en)/i.test(name) ? 0 : /^(wlan|wl|wifi)/i.test(name) ? 1 : 2;
      if (score < bestScore) {
        best = a.address;
        bestScore = score;
      }
    }
  });
  return best;
}

function systemAddress(): string | null {
  return pickLanAddress(os.networkInterfaces() as unknown as { [name: string]: Iface[] });
}

function newCode(): string {
  let out = "";
  while (out.length < CODE_LENGTH) {
    const bytes = crypto.randomBytes(16);
    for (let i = 0; i < bytes.length && out.length < CODE_LENGTH; i++) {
      // 248 = 31 * 8: reject the tail so every letter is equally likely
      if (bytes[i] < 248) out += CODE_ALPHABET.charAt(bytes[i] % CODE_ALPHABET.length);
    }
  }
  return out;
}

function wipe(e: Entry): void {
  e.login = undefined;
  e.password = undefined;
  e.wipeAt = undefined;
}

export class PairServer {
  private entries: { [code: string]: Entry } = {};
  private server: http.Server | null = null;
  private starting: Promise<number> | null = null;
  private port = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private idleCloseAt = 0;
  private bad: { [ip: string]: { count: number; since: number; blockedUntil: number } } = {};
  private now: () => number;
  private preferredPort: number;
  private host: string;
  private address: () => string | null;
  private ttl: number;

  constructor(opts: PairOptions = {}) {
    this.now = opts.now || Date.now;
    this.preferredPort = opts.preferredPort === undefined ? PREFERRED_PORT : opts.preferredPort;
    this.host = opts.host || "0.0.0.0";
    this.address = opts.address || systemAddress;
    this.ttl = opts.ttlMs || CODE_TTL_MS;
  }

  // ---- service methods ------------------------------------------------------------------------------------------

  /**
   * Starts the server (once) and returns a code to show as a QR. Reuses the newest still-waiting code unless
   * `renew` is set; a renewed code replaces the older waiting ones (a phone page opened on an old one still works).
   */
  async start(renew?: boolean): Promise<PairInfo> {
    const addr = this.address();
    if (!addr) throw new Error("no LAN address");
    const port = await this.listen();
    this.sweep();
    let entry: Entry | null = null;
    const codes = Object.keys(this.entries);
    for (let i = 0; i < codes.length; i++) {
      const e = this.entries[codes[i]];
      if (e.phase === "waiting" && !e.next && (!entry || e.expiresAt > entry.expiresAt)) entry = e;
    }
    if (!entry || renew) {
      const fresh = this.mint();
      if (entry) {
        const old = this.entries;
        Object.keys(old).forEach((c) => {
          if (old[c].phase === "waiting" && !old[c].next && c !== fresh.code) old[c].next = fresh.code;
        });
      }
      entry = fresh;
    }
    this.idleCloseAt = 0;
    this.reschedule();
    return {
      url: "http://" + addr + ":" + port + "/p/" + entry.code,
      code: entry.code,
      expiresAt: entry.expiresAt,
    };
  }

  /**
   * the TV asks for the credentials. They are kept for TAKEN_GRACE_MS after the first hand-over (the Luna reply may
   * be lost, then the app polls again), wiped by `result` or when that window ends; never handed out after that.
   */
  poll(code: string): PairPoll {
    this.sweep();
    const e = this.live(code);
    if (!e) return { state: "expired" };
    if (e.phase === "waiting") return { state: "waiting" };
    if (e.phase === "submitted") {
      e.phase = "taken";
      e.wipeAt = this.now() + TAKEN_GRACE_MS;
      this.reschedule();
    }
    if (e.phase === "taken" && e.password !== undefined && e.login !== undefined)
      return { state: "received", login: e.login, password: e.password };
    return { state: "expired" }; // handed over long ago (or finished): the credentials are gone
  }

  /** the TV's verdict after it tried to sign in; a failure opens a fresh code for the phone's retry */
  result(code: string, ok: boolean, message?: string): void {
    this.sweep();
    const e = this.live(code);
    if (!e || (e.phase !== "taken" && e.phase !== "submitted")) return;
    wipe(e);
    e.expiresAt = Math.min(e.expiresAt, this.now() + RESULT_GRACE_MS);
    if (ok) {
      e.phase = "ok";
    } else {
      e.phase = "failed";
      e.message = typeof message === "string" ? message.slice(0, 200) : "";
      e.retry = this.mint().code;
    }
    this.reschedule();
  }

  /** the TV left the sign-in screen: unclaimed codes die, the server closes once nothing is in flight */
  stop(): void {
    const codes = Object.keys(this.entries);
    for (let i = 0; i < codes.length; i++) {
      const e = this.entries[codes[i]];
      if (e.phase === "waiting" || e.phase === "submitted") {
        wipe(e);
        delete this.entries[codes[i]]; // typed on the phone but never picked up: the TV left, drop it
      } else wipe(e); // taken: the verdict is no longer wanted
    }
    this.sweep();
    if (!Object.keys(this.entries).length) this.close();
    else this.reschedule();
  }

  /** closes the listener now and forgets everything (tests, shutdown) */
  close(): Promise<void> {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.entries = {};
    this.bad = {};
    this.idleCloseAt = 0;
    const server = this.server;
    this.server = null;
    this.starting = null;
    this.port = 0;
    return new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve()));
  }

  /** the listening port (0 when closed) */
  listeningPort(): number {
    return this.port;
  }

  // ---- codes ----------------------------------------------------------------------------------------------------

  private mint(): Entry {
    let code = newCode();
    while (this.entries[code]) code = newCode();
    const e: Entry = { code, expiresAt: this.now() + this.ttl, phase: "waiting" };
    this.entries[code] = e;
    return e;
  }

  private sweep(): void {
    const t = this.now();
    Object.keys(this.entries).forEach((c) => {
      const e = this.entries[c];
      if (e.expiresAt <= t) {
        wipe(e);
        delete this.entries[c];
      } else if (e.wipeAt !== undefined && e.wipeAt <= t) wipe(e);
    });
    if (!Object.keys(this.entries).length && !this.idleCloseAt && this.server)
      this.idleCloseAt = t + IDLE_CLOSE_MS;
  }

  private live(code: string): Entry | null {
    const e = this.entries[String(code || "").toUpperCase()];
    return e && e.expiresAt > this.now() ? e : null;
  }

  /** follows «replaced by a renewed code» links to the entry the TV is polling */
  private current(e: Entry): Entry {
    let cur = e;
    for (
      let i = 0;
      i < 20 && cur.next && this.entries[cur.next] && this.entries[cur.next].expiresAt > this.now();
      i++
    )
      cur = this.entries[cur.next];
    return cur;
  }

  /** one timer, aimed at the next expiry or the idle close */
  private reschedule(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (!this.server) return;
    let at = this.idleCloseAt || 0;
    Object.keys(this.entries).forEach((c) => {
      const e = this.entries[c];
      const x =
        e.wipeAt !== undefined && e.login !== undefined ? Math.min(e.wipeAt, e.expiresAt) : e.expiresAt;
      if (!at || x < at) at = x;
    });
    if (!at) return;
    const wait = Math.max(50, at - this.now() + 5);
    this.timer = setTimeout(() => {
      this.timer = null;
      this.sweep();
      if (this.idleCloseAt && this.idleCloseAt <= this.now() && !Object.keys(this.entries).length) {
        void this.close();
      } else this.reschedule();
    }, wait);
    const t = this.timer as unknown as { unref?: () => void };
    if (t && typeof t.unref === "function") t.unref();
  }

  // ---- HTTP -----------------------------------------------------------------------------------------------------

  private listen(): Promise<number> {
    if (this.starting) return this.starting;
    const tryPort = (port: number): Promise<number> =>
      new Promise<number>((resolve, reject) => {
        const server = http.createServer((req, res) => this.handle(req, res));
        server.on("error", (err: NodeJS.ErrnoException) => {
          if (port !== 0 && err && err.code === "EADDRINUSE") resolve(tryPort(0));
          else reject(err);
        });
        server.listen(port, this.host, () => {
          this.server = server;
          resolve((server.address() as { port: number }).port);
        });
      });
    this.starting = tryPort(this.preferredPort).then(
      (p) => {
        this.port = p;
        return p;
      },
      (e) => {
        this.starting = null;
        throw e;
      },
    );
    return this.starting;
  }

  private tooMany(ip: string): boolean {
    const b = this.bad[ip];
    return !!b && b.blockedUntil > this.now();
  }

  private badCode(ip: string): void {
    const t = this.now();
    // forget idle entries so the table cannot grow without bound
    Object.keys(this.bad).forEach((k) => {
      if (this.bad[k].since + RATE_WINDOW_MS < t && this.bad[k].blockedUntil <= t) delete this.bad[k];
    });
    let b = this.bad[ip];
    if (!b || b.since + RATE_WINDOW_MS < t) b = this.bad[ip] = { count: 0, since: t, blockedUntil: 0 };
    b.count++;
    if (b.count >= RATE_LIMIT) b.blockedUntil = t + RATE_WINDOW_MS;
  }

  private send(res: http.ServerResponse, status: number, type: string, body: string): void {
    res.writeHead(status, {
      "Content-Type": type + "; charset=utf-8",
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy":
        "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; form-action 'self'",
    });
    res.end(body);
  }

  private sendHtml(res: http.ServerResponse, status: number, body: string): void {
    this.send(res, status, "text/html", body);
  }

  private sendJson(res: http.ServerResponse, body: unknown): void {
    this.send(res, 200, "application/json", JSON.stringify(body));
  }

  /** request listener (also exercised directly by tests through a real server) */
  handle(req: http.IncomingMessage, res: http.ServerResponse): void {
    const method = req.method || "GET";
    const ip = (req.socket && req.socket.remoteAddress) || "?";
    const m = /^\/p\/([A-Za-z0-9]{1,32})(\/status)?\/?(?:\?.*)?$/.exec(req.url || "");
    if (this.tooMany(ip)) {
      res.writeHead(429, { "Retry-After": "60", "Content-Type": "text/plain; charset=utf-8" });
      res.end("Too many requests");
      return;
    }
    if (!m || (method !== "GET" && method !== "POST" && method !== "HEAD")) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Not found");
      return;
    }
    this.sweep();
    const entry = this.live(m[1]);
    const wantsStatus = !!m[2];
    if (!entry) {
      this.badCode(ip);
      if (wantsStatus) return this.sendJson(res, { state: "expired", message: "" });
      return this.sendHtml(res, 404, expiredPage());
    }
    if (wantsStatus) {
      if (method === "POST") {
        res.writeHead(405);
        res.end();
        return;
      }
      return this.sendJson(res, this.statusOf(entry));
    }
    if (method === "POST") {
      this.readForm(req).then(
        (form) => this.submit(res, entry, form),
        (e: Error) => {
          res.writeHead(413, { "Content-Type": "text/plain; charset=utf-8", Connection: "close" });
          res.end(e.message);
        },
      );
      return;
    }
    // GET /p/<code>: a finished attempt shows its status, a fresh code the form
    const e = this.current(entry);
    this.sendHtml(res, 200, phonePage(e.code, e.phase === "waiting" ? "form" : "status"));
  }

  private statusOf(entry: Entry): { state: PhoneState; message: string; retry?: string } {
    const e = this.current(entry);
    switch (e.phase) {
      case "waiting":
        return { state: "waiting", message: "" };
      case "submitted":
      case "taken":
        return { state: "received", message: "" };
      case "ok":
        return { state: "ok", message: "" };
      default:
        return { state: "failed", message: e.message || "", retry: e.retry };
    }
  }

  private readForm(req: http.IncomingMessage): Promise<{ [k: string]: string | string[] | undefined }> {
    return new Promise((resolve, reject) => {
      let body = "";
      let tooBig = false;
      req.setEncoding("utf8");
      req.on("data", (chunk: string) => {
        if (tooBig) return;
        body += chunk;
        if (body.length > MAX_BODY) {
          tooBig = true;
          reject(new Error("body too large"));
        }
      });
      req.on("end", () => {
        if (!tooBig) resolve(parseQuery(body));
      });
      req.on("error", reject);
    });
  }

  private submit(
    res: http.ServerResponse,
    entry: Entry,
    form: { [k: string]: string | string[] | undefined },
  ): void {
    const e = this.current(entry);
    const one = (v: string | string[] | undefined): string => (Array.isArray(v) ? v[0] : v) || "";
    const login = one(form.login).trim();
    const password = one(form.password);
    if (e.phase !== "waiting") return this.sendHtml(res, 200, phonePage(e.code, "status"));
    if (!login || !password || login.length > MAX_FIELD || password.length > MAX_FIELD) {
      return this.sendHtml(res, 400, phonePage(e.code, "form", "Введите логин и пароль"));
    }
    e.login = login;
    e.password = password;
    e.phase = "submitted";
    // credentials never outlive RESULT_GRACE_MS after the phone sent them, whatever the code's own ttl was
    e.expiresAt = Math.min(e.expiresAt, this.now() + RESULT_GRACE_MS);
    this.reschedule();
    this.sendHtml(res, 200, phonePage(e.code, "status"));
  }
}

let shared: PairServer | null = null;
/** the process-wide pairing server (TV service and dev server) */
export function sharedPair(): PairServer {
  if (!shared) shared = new PairServer();
  return shared;
}
