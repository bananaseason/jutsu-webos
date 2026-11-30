// JutsuClient: one session (cookie jar + UA) talking to jut.su: throttle, retries, windows-1251, hashes.
import type { Cookie, ErrorCode, Session } from "../../shared/types";
import { CookieJar } from "./net/cookies";
import { decodeBody, encodeForm, percentEncodeCp1251 } from "./net/cp1251";
import { request as realRequest } from "./net/http";
import type { RequestOptions, Response } from "./net/http";
import { jutsuThrottle, retryableStatus, withRetries } from "./net/throttle";
import type { Throttle } from "./net/throttle";
import * as site from "./site";

export const SITE_CONST = site.SITE;

export const DEFAULT_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36";

type LoginState = ReturnType<typeof site.parseLoginState>;

export class ServiceError extends Error {
  code: ErrorCode;
  constructor(code: ErrorCode, message: string) {
    super(message);
    this.name = "ServiceError";
    this.code = code;
    Object.setPrototypeOf(this, ServiceError.prototype);
  }
}

/** a progress save dropped because a newer request for the same episode was sent or queued meanwhile */
export class SupersededError extends Error {
  constructor() {
    super("superseded");
    this.name = "SupersededError";
    Object.setPrototypeOf(this, SupersededError.prototype);
  }
}

export interface JutsuDeps {
  request?: (opts: RequestOptions) => Promise<Response>;
  throttle?: Throttle;
  sleep?: (ms: number) => Promise<void>;
  backoffMs?: number;
  timeoutMs?: number;
}

export interface GetOptions {
  /** asked before every (re)try, after the throttle wait; true → the call is dropped with SupersededError */
  superseded?: () => boolean;
}

export interface PostOptions {
  /** ajax = XMLHttpRequest from the page's JS (UTF-8 body); false = a plain browser form post (windows-1251) */
  ajax?: boolean;
}

const BASE = (): string => SITE_CONST.BASE_URL.replace(/\/+$/, "");

/** UTF-8 form encoding like jQuery's `$.param` */
function encodeFormUtf8(fields: { [k: string]: string }): string {
  const enc = (s: string): string =>
    encodeURIComponent(s)
      .replace(/%20/g, "+")
      .replace(/[!'()*~]/g, (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase());
  return Object.keys(fields)
    .map((k) => enc(k) + "=" + enc(String(fields[k])))
    .join("&");
}

export class JutsuClient {
  readonly ua: string;
  private jar: CookieJar;
  private sessionLogin: string | undefined;
  private deps: JutsuDeps;
  /** dle_login_hash of the last page ("" = anonymous, null = no page seen) */
  loginHash: string | null = null;
  /** the player's own the_login_hash of the last episode page */
  playerHash: string | null = null;

  constructor(session?: Session, ua?: string, deps: JutsuDeps = {}) {
    this.ua = ua || DEFAULT_UA;
    this.jar = new CookieJar(session && session.cookies ? session.cookies : []);
    this.sessionLogin = session && session.login;
    this.deps = deps;
  }

  session(): Session {
    const cookies: Cookie[] = this.jar.toCookies();
    const s: Session = { cookies };
    if (this.sessionLogin) s.login = this.sessionLogin;
    return s;
  }

  setLogin(login: string | undefined): void {
    this.sessionLogin = login;
  }

  cookie(name: string): string | undefined {
    return this.jar.get(name);
  }

  hasLoginCookies(): boolean {
    return !!this.jar.get("dle_user_id") && !!this.jar.get("dle_password");
  }

  forgetLoginHashes(): void {
    this.loginHash = null;
    this.playerHash = null;
  }

  get(path: string, query?: { [k: string]: string }, opts: GetOptions = {}): Promise<string> {
    return this.send("GET", path, query, undefined, false, opts.superseded);
  }

  post(path: string, form: { [k: string]: string }, opts: PostOptions = {}): Promise<string> {
    return this.send("POST", path, undefined, form, opts.ajax !== false, undefined);
  }

  private urlOf(path: string, query?: { [k: string]: string }): string {
    let url: string;
    if (/^https?:\/\//i.test(path)) {
      const base = BASE();
      if (path.indexOf(base + "/") !== 0 && path !== base)
        throw new ServiceError("bad_request", "foreign URL: " + path);
      url = path;
    } else url = BASE() + (path.charAt(0) === "/" ? path : "/" + path);
    if (query) {
      const q = Object.keys(query)
        .map((k) => percentEncodeCp1251(k) + "=" + percentEncodeCp1251(String(query[k])))
        .join("&");
      if (q) url += (url.indexOf("?") >= 0 ? "&" : "?") + q;
    }
    return url;
  }

  private async send(
    method: string,
    path: string,
    query: { [k: string]: string } | undefined,
    form: { [k: string]: string } | undefined,
    ajax: boolean,
    superseded: (() => boolean) | undefined,
  ): Promise<string> {
    const url = this.urlOf(path, query);
    const headers: { [k: string]: string } = {
      "User-Agent": this.ua,
      Accept: ajax ? "*/*" : "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
      "Accept-Language": "ru,en;q=0.8",
      Referer: BASE() + "/",
    };
    let body: string | undefined;
    if (form) {
      if (ajax) {
        headers["X-Requested-With"] = "XMLHttpRequest";
        headers["Content-Type"] = "application/x-www-form-urlencoded; charset=UTF-8";
        body = encodeFormUtf8(form);
      } else {
        headers["Content-Type"] = "application/x-www-form-urlencoded";
        headers["Origin"] = BASE();
        body = encodeForm(form);
      }
    }
    const doRequest = this.deps.request || realRequest;
    const throttle = this.deps.throttle || jutsuThrottle;
    let last: { res: Response; text: string; st: LoginState } | null = null;
    try {
      await withRetries(
        async () => {
          const res = await doRequest({
            method,
            url,
            headers,
            body,
            jar: this.jar,
            timeoutMs: this.deps.timeoutMs || 20000,
          });
          const text = decodeBody(res.body, res.headers["content-type"] as string | undefined);
          last = { res, text, st: safeState(text) };
          return res;
        },
        {
          attempts: 3,
          backoffMs: this.deps.backoffMs === undefined ? 1000 : this.deps.backoffMs,
          sleep: this.deps.sleep,
          before: async () => {
            await throttle.wait();
            if (superseded && superseded()) throw new SupersededError();
          },
          retryResult: (r) => retryableStatus(r.status) && !(last && last.st.cloudflare),
        },
      );
    } catch (e) {
      const err = e as { message?: string };
      if (e instanceof ServiceError || e instanceof SupersededError) throw e;
      throw new ServiceError("network", String(err && err.message ? err.message : e));
    }
    const { res, text, st } = last as unknown as { res: Response; text: string; st: LoginState };
    if (st.cloudflare) throw new ServiceError("cloudflare", "jut.su answered with a Cloudflare challenge");
    if (res.status === 404) throw new ServiceError("not_found", "404 " + method + " " + path);
    if (res.status >= 400)
      throw new ServiceError("network", "HTTP " + res.status + " " + method + " " + path);
    if (st.loginHash !== null) this.loginHash = st.loginHash;
    if (st.playerHash) this.playerHash = st.playerHash;
    return text;
  }
}

function safeState(text: string): LoginState {
  try {
    return site.parseLoginState(text);
  } catch {
    return { loginHash: null, playerHash: null, anonymous: false, cloudflare: false };
  }
}
