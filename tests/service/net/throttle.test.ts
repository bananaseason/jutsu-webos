import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Throttle, retryableStatus, withRetries } from "../../../service/src/net/throttle";

describe("Throttle", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("spaces callers at least 1 s apart, in order", async () => {
    const t = new Throttle(1000);
    const times: number[] = [];
    const start = Date.now();
    const calls = [0, 1, 2].map(() => t.wait().then(() => times.push(Date.now() - start)));
    await vi.advanceTimersByTimeAsync(3000);
    await Promise.all(calls);
    expect(times).toEqual([0, 1000, 2000]);
  });

  it("does not delay after a quiet period", async () => {
    const t = new Throttle(1000);
    await t.wait();
    await vi.advanceTimersByTimeAsync(5000);
    const t0 = Date.now();
    await t.wait();
    expect(Date.now() - t0).toBe(0);
  });
});

describe("withRetries", () => {
  const sleeps: number[] = [];
  const sleep = (ms: number) => {
    sleeps.push(ms);
    return Promise.resolve();
  };
  beforeEach(() => (sleeps.length = 0));

  it("retries retryable errors with doubling backoff, 3 attempts", async () => {
    let n = 0;
    const e = Object.assign(new Error("net"), { retryable: true });
    await expect(
      withRetries(
        () => {
          n++;
          return Promise.reject(e);
        },
        { sleep },
      ),
    ).rejects.toBe(e);
    expect(n).toBe(3);
    expect(sleeps).toEqual([1000, 2000]);
  });

  it("does not retry other errors", async () => {
    let n = 0;
    await expect(
      withRetries(
        () => {
          n++;
          return Promise.reject(new Error("fatal"));
        },
        { sleep },
      ),
    ).rejects.toThrow("fatal");
    expect(n).toBe(1);
  });

  it("retries 5xx/429 results but returns 4xx at once", async () => {
    const seq = [503, 429, 200];
    const r = await withRetries(() => Promise.resolve(seq.shift() as number), {
      sleep,
      retryResult: retryableStatus,
    });
    expect(r).toBe(200);
    expect(await withRetries(() => Promise.resolve(404), { sleep, retryResult: retryableStatus })).toBe(404);
  });

  it("hands back the last bad result after the attempts", async () => {
    expect(await withRetries(() => Promise.resolve(500), { sleep, retryResult: retryableStatus })).toBe(500);
  });
});
