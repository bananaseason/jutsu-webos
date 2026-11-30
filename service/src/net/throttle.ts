// Politeness towards jut.su: ≥ 1 s between requests (shared by every call in the process) and retries with backoff.

export class Throttle {
  private nextSlot = 0;

  constructor(
    private minIntervalMs: number = 1000,
    private now: () => number = Date.now,
  ) {}

  /** Resolves when this caller may send its request; callers are served in order, `minIntervalMs` apart. */
  wait(): Promise<void> {
    const t = this.now();
    const slot = Math.max(t, this.nextSlot);
    this.nextSlot = slot + this.minIntervalMs;
    const delay = slot - t;
    if (delay <= 0) return Promise.resolve();
    return new Promise((resolve) => setTimeout(resolve, delay));
  }
}

/** one throttle for all jut.su traffic of the process */
export const jutsuThrottle = new Throttle(1000);

export interface RetryOptions<T> {
  attempts?: number; // total tries, default 3
  backoffMs?: number; // first pause, doubled each time; default 1000
  /** a *returned* value that deserves another try (5xx / 429) */
  retryResult?: (r: T) => boolean;
  /** a *thrown* error that deserves another try (default: error.retryable === true) */
  retryError?: (e: unknown) => boolean;
  sleep?: (ms: number) => Promise<void>;
  /** called before each try; the Throttle goes here */
  before?: () => Promise<void>;
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function defaultRetryError(e: unknown): boolean {
  return !!e && (e as { retryable?: boolean }).retryable === true;
}

/** Runs `op` up to `attempts` times. The last result / error is returned / thrown as is. */
export async function withRetries<T>(
  op: (attempt: number) => Promise<T>,
  opts: RetryOptions<T> = {},
): Promise<T> {
  const attempts = Math.max(1, opts.attempts === undefined ? 3 : opts.attempts);
  const backoff = opts.backoffMs === undefined ? 1000 : opts.backoffMs;
  const sleep = opts.sleep || defaultSleep;
  const retryError = opts.retryError || defaultRetryError;
  for (let attempt = 1; ; attempt++) {
    if (opts.before) await opts.before();
    let result: T;
    try {
      result = await op(attempt);
    } catch (e) {
      if (attempt >= attempts || !retryError(e)) throw e;
      await sleep(backoff * Math.pow(2, attempt - 1));
      continue;
    }
    if (attempt >= attempts || !opts.retryResult || !opts.retryResult(result)) return result;
    await sleep(backoff * Math.pow(2, attempt - 1));
  }
}

export function retryableStatus(status: number): boolean {
  return status === 429 || status >= 500;
}
