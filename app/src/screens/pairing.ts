// Phone sign-in on the TV side (docs/PRODUCT.md §3.1a): asks the service for a pairing code, keeps polling for the
// credentials typed on the phone, renews the code before it expires and reports the verdict back to the phone page.
// Plain logic over a small API so it is testable without the UI.
import { call } from "../platform/bridge";

export interface PairInfo {
  url: string;
  code: string;
  expiresAt: number;
}

export interface PairPollReply {
  state: "waiting" | "received" | "expired";
  login?: string;
  password?: string;
}

export interface PairingApi {
  start(renew?: boolean): Promise<PairInfo>;
  poll(code: string): Promise<PairPollReply>;
  result(code: string, ok: boolean, message?: string): Promise<unknown>;
  stop(): Promise<unknown>;
}

export const serviceApi: PairingApi = {
  start: (renew) => call("pairStart", renew ? { renew: true } : {}),
  poll: (code) => call("pairPoll", { code }),
  result: (code, ok, message) => call("pairResult", { code, ok, message }),
  stop: () => call("pairStop", {}),
};

export interface PairingHandlers {
  /** a new (or the first) code to show as a QR */
  onInfo(info: PairInfo): void;
  /** the service cannot pair (no LAN address, server error): hide the QR, fall back to the keyboard */
  onUnavailable(): void;
  /** the phone sent the credentials; polling pauses until `finish` */
  onReceived(login: string, password: string): void;
}

export const POLL_MS = 2000;
/** mutable for tests */
export const timing = { pollMs: POLL_MS };
/** a new code is made this long before the shown one expires */
export const RENEW_BEFORE_MS = 40 * 1000;
/** consecutive failed polls before the QR is given up */
const MAX_FAILS = 5;

export class Pairing {
  private info: PairInfo | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private fails = 0;
  private gone = false;
  private paused = false;
  private receivedCode = "";

  constructor(
    private api: PairingApi,
    private handlers: PairingHandlers,
    private now: () => number = Date.now,
  ) {}

  /** first code + polling; resolves when the first code is shown (or the QR was given up) */
  async begin(): Promise<void> {
    if (!(await this.fetch(false))) return;
    this.schedule();
  }

  /** the TV's verdict for the credentials from the phone; after a failure a fresh code is shown and polling resumes */
  async finish(ok: boolean, message?: string): Promise<void> {
    const code = this.receivedCode;
    if (code) {
      try {
        await this.api.result(code, ok, message);
      } catch {
        /* the phone page just keeps its «Телевизор входит…» until the code expires */
      }
    }
    if (ok || this.gone) return;
    this.paused = false;
    if (await this.fetch(false)) this.schedule();
  }

  dispose(): void {
    this.gone = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.api.stop().then(
      () => undefined,
      () => undefined,
    );
  }

  /** asks for a code; false = given up or disposed */
  private async fetch(renew: boolean): Promise<boolean> {
    try {
      const info = await this.api.start(renew);
      if (this.gone) return false;
      this.info = info;
      this.fails = 0;
      this.handlers.onInfo(info);
      return true;
    } catch {
      if (!this.gone) this.handlers.onUnavailable();
      return false;
    }
  }

  private schedule(): void {
    if (this.gone || this.paused) return;
    this.timer = setTimeout(() => void this.tick(), timing.pollMs);
  }

  private async tick(): Promise<void> {
    this.timer = null;
    if (this.gone || this.paused || !this.info) return;
    try {
      if (this.now() >= this.info.expiresAt - RENEW_BEFORE_MS) {
        const info = await this.api.start(true);
        if (this.gone) return;
        this.info = info;
        this.handlers.onInfo(info);
      }
      const r = await this.api.poll(this.info.code);
      if (this.gone) return;
      this.fails = 0;
      if (r.state === "received" && r.login && r.password) {
        this.paused = true;
        this.receivedCode = this.info.code;
        this.handlers.onReceived(r.login, r.password);
        return;
      }
      if (r.state === "expired") {
        const info = await this.api.start(false);
        if (this.gone) return;
        this.info = info;
        this.handlers.onInfo(info);
      }
    } catch {
      this.fails++;
      if (this.fails >= MAX_FAILS && !this.gone) {
        this.handlers.onUnavailable();
        return;
      }
    }
    this.schedule();
  }
}
