import "./setup";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Pairing, POLL_MS, RENEW_BEFORE_MS, timing } from "../../app/src/screens/pairing";
import type { PairInfo, PairingApi, PairPollReply } from "../../app/src/screens/pairing";
import { qrShape } from "../../app/src/ui/qr";

let t = 1_000_000;
let n = 0;
let polls: PairPollReply[];
let calls: string[];
let failStart: boolean;
let failPoll: boolean;

const api: PairingApi = {
  start: async (renew) => {
    calls.push(renew ? "start+" : "start");
    if (failStart) throw new Error("no LAN");
    n++;
    return { url: "http://10.0.0.5:47800/p/CODE000" + n, code: "CODE000" + n, expiresAt: t + 300_000 };
  },
  poll: async (code) => {
    calls.push("poll " + code);
    if (failPoll) throw new Error("bus");
    return polls.shift() || { state: "waiting" };
  },
  result: async (code, ok, message) => void calls.push("result " + code + " " + ok + " " + (message || "")),
  stop: async () => void calls.push("stop"),
};

function make() {
  const infos: PairInfo[] = [];
  const got: string[] = [];
  let dead = 0;
  const p = new Pairing(
    api,
    {
      onInfo: (i) => infos.push(i),
      onUnavailable: () => dead++,
      onReceived: (l, pw) => got.push(l + ":" + pw),
    },
    () => t,
  );
  return { p, infos, got, dead: () => dead };
}

beforeEach(() => {
  vi.useFakeTimers();
  t = 1_000_000;
  n = 0;
  polls = [];
  calls = [];
  failStart = false;
  failPoll = false;
  timing.pollMs = POLL_MS;
});
afterEach(() => {
  vi.useRealTimers();
});

const tick = (ms: number) => vi.advanceTimersByTimeAsync(ms);

describe("Pairing", () => {
  it("shows the first code, polls every 2 s and hands over the credentials once", async () => {
    const m = make();
    await m.p.begin();
    expect(m.infos.map((i) => i.code)).toEqual(["CODE0001"]);
    await tick(POLL_MS);
    expect(calls.filter((c) => c.indexOf("poll") === 0).length).toBe(1);
    polls.push({ state: "received", login: "u", password: "p" });
    await tick(POLL_MS);
    expect(m.got).toEqual(["u:p"]);
    const before = calls.length;
    await tick(POLL_MS * 3); // paused: no more polling until finish()
    expect(calls.length).toBe(before);
  });

  it("success: reports ok to the phone and does not start a new code", async () => {
    const m = make();
    await m.p.begin();
    polls.push({ state: "received", login: "u", password: "p" });
    await tick(POLL_MS);
    await m.p.finish(true);
    expect(calls).toContain("result CODE0001 true ");
    expect(m.infos.length).toBe(1);
  });

  it("failure: reports it with the message, shows a fresh code and resumes polling", async () => {
    const m = make();
    await m.p.begin();
    polls.push({ state: "received", login: "u", password: "bad" });
    await tick(POLL_MS);
    await m.p.finish(false, "Неверный логин или пароль — попробуйте ещё раз");
    expect(calls).toContain("result CODE0001 false Неверный логин или пароль — попробуйте ещё раз");
    expect(m.infos.map((i) => i.code)).toEqual(["CODE0001", "CODE0002"]);
    calls.length = 0;
    await tick(POLL_MS);
    expect(calls).toEqual(["poll CODE0002"]);
  });

  it("renews the code before it expires", async () => {
    const m = make();
    await m.p.begin();
    t += 300_000 - RENEW_BEFORE_MS; // 40 s left
    await tick(POLL_MS);
    expect(calls).toContain("start+");
    expect(m.infos.map((i) => i.code)).toEqual(["CODE0001", "CODE0002"]);
    expect(calls.filter((c) => c.indexOf("poll") === 0)).toEqual(["poll CODE0002"]);
  });

  it("asks for a new code when the service says the code expired", async () => {
    const m = make();
    await m.p.begin();
    polls.push({ state: "expired" });
    await tick(POLL_MS);
    expect(m.infos.map((i) => i.code)).toEqual(["CODE0001", "CODE0002"]);
  });

  it("gives the QR up when the service cannot pair", async () => {
    failStart = true;
    const m = make();
    await m.p.begin();
    expect(m.dead()).toBe(1);
    expect(m.infos.length).toBe(0);
    await tick(POLL_MS * 3);
    expect(calls).toEqual(["start"]); // no polling without a code
  });

  it("tolerates a few failed polls, gives up after five in a row", async () => {
    const m = make();
    await m.p.begin();
    failPoll = true;
    await tick(POLL_MS * 4);
    expect(m.dead()).toBe(0);
    await tick(POLL_MS * 2);
    expect(m.dead()).toBe(1);
  });

  it("dispose stops polling and tells the service", async () => {
    const m = make();
    await m.p.begin();
    m.p.dispose();
    calls.length = 0;
    await tick(POLL_MS * 3);
    expect(calls).toEqual([]);
  });

  it("dispose calls pairStop", async () => {
    const m = make();
    await m.p.begin();
    calls.length = 0;
    m.p.dispose();
    expect(calls).toEqual(["stop"]);
  });
});

describe("qrShape", () => {
  it("draws a versioned QR with a 4-module quiet zone as runs of dark modules", () => {
    const s = qrShape("http://192.168.100.100:47800/p/ABCDEFGH");
    expect(s.size).toBe(29 + 8); // version 3 + quiet zone
    expect(s.path).toMatch(/^M4 4h7v1h-7z/); // the finder pattern starts the first row
    expect(s.path.length).toBeGreaterThan(500);
  });
  it("grows with longer text", () => {
    expect(qrShape("x".repeat(100)).size).toBeGreaterThan(qrShape("x").size);
  });
});
