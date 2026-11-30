import * as http from "http";
import { afterEach, describe, expect, it } from "vitest";
import { NowPlayingStatus, STALE_MS } from "../../service/src/status";

function get(port: number, path: string): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    http
      .get({ host: "127.0.0.1", port, path }, (res) => {
        let body = "";
        res.on("data", (c) => (body += c));
        res.on("end", () => resolve({ status: res.statusCode || 0, body }));
      })
      .on("error", reject);
  });
}

const report = {
  state: "playing" as const,
  path: "horimiya/season-2/episode-8.html",
  slug: "horimiya",
  animeTitle: "Хоримия",
  title: "Ночёвка",
  season: 2,
  episode: 8,
  positionS: 600,
  durationS: 1420,
  quality: 1080,
};

let st: NowPlayingStatus | null = null;
afterEach(() => {
  if (st) st.close();
  st = null;
});

describe("LAN status endpoint", () => {
  it("is idle before any report", () => {
    st = new NowPlayingStatus(0, "127.0.0.1", () => 1000);
    expect(st.snapshot().state).toBe("idle");
  });

  it("serves the last report and extrapolates the position while playing", async () => {
    let now = 1000;
    st = new NowPlayingStatus(0, "127.0.0.1", () => now);
    st.report(report);
    await new Promise((r) => setTimeout(r, 30));
    now += 12000;
    const r = await get(st.listeningPort() as number, "/status");
    expect(r.status).toBe(200);
    const j = JSON.parse(r.body);
    expect(j).toMatchObject({
      app: "jutsu-webos",
      state: "playing",
      animeTitle: "Хоримия",
      season: 2,
      episode: 8,
    });
    expect(j.positionS).toBe(612);
    expect((await get(st.listeningPort() as number, "/nope")).status).toBe(404);
  });

  it("paused does not move; stopped and stale reports read idle", () => {
    let now = 0;
    st = new NowPlayingStatus(0, "127.0.0.1", () => now);
    st.report({ ...report, state: "paused" });
    now += 30000;
    expect(st.snapshot().positionS).toBe(600);
    now += STALE_MS;
    expect(st.snapshot().state).toBe("idle");
    st.report({ ...report, state: "stopped" });
    expect(st.snapshot().state).toBe("idle");
  });

  it("never runs past the duration", () => {
    let now = 0;
    st = new NowPlayingStatus(0, "127.0.0.1", () => now);
    st.report({ ...report, positionS: 1415 });
    now += 30000;
    expect(st.snapshot().positionS).toBe(1420);
  });
});
