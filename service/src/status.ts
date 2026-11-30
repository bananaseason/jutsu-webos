// What the app plays, for the home network: GET http://<TV>:47801/status → JSON (docs/INTEGRATION.md).
// The app reports through the `nowPlaying` method (on every play/pause/episode change and every 10 s while playing);
// this module keeps the last report and serves it, extrapolating the position while the video plays. Read-only, no
// credentials, nothing but what is on the screen. Node 0.12: http only.
import * as http from "http";
import type { NowPlayingReport } from "../../shared/api";

export const STATUS_PORT = 47801;
/** a "playing" report older than this means the app is gone (killed, TV off): reported as idle */
export const STALE_MS = 45000;

declare const __APP_VERSION__: string | undefined;

interface Stored extends NowPlayingReport {
  receivedAt: number;
}

export interface StatusSnapshot {
  app: "jutsu-webos";
  version: string;
  state: "idle" | NowPlayingReport["state"];
  path?: string;
  slug?: string;
  animeTitle?: string;
  title?: string;
  season?: number;
  episode?: number;
  positionS?: number;
  durationS?: number;
  quality?: number;
  /** unix ms of the app's last report */
  updatedAt?: number;
}

export class NowPlayingStatus {
  private current: Stored | null = null;
  private server: http.Server | null = null;
  private failed = false;

  constructor(
    private readonly port: number = STATUS_PORT,
    private readonly host: string = "0.0.0.0",
    private readonly now: () => number = Date.now,
  ) {}

  report(r: NowPlayingReport): void {
    this.current = {
      state: r.state,
      path: r.path,
      slug: r.slug,
      animeTitle: r.animeTitle,
      title: r.title,
      season: r.season,
      episode: r.episode,
      positionS: r.positionS,
      durationS: r.durationS,
      quality: r.quality,
      receivedAt: this.now(),
    };
    this.ensureServer();
  }

  snapshot(): StatusSnapshot {
    const version = typeof __APP_VERSION__ === "string" ? __APP_VERSION__ : "dev";
    const c = this.current;
    if (!c || c.state === "stopped") return { app: "jutsu-webos", version, state: "idle" };
    const age = this.now() - c.receivedAt;
    if (age > STALE_MS) return { app: "jutsu-webos", version, state: "idle" };
    let pos = c.positionS;
    if (c.state === "playing") pos = pos + age / 1000;
    if (c.durationS > 0 && pos > c.durationS) pos = c.durationS;
    return {
      app: "jutsu-webos",
      version,
      state: c.state,
      path: c.path,
      slug: c.slug,
      animeTitle: c.animeTitle,
      title: c.title,
      season: c.season,
      episode: c.episode,
      positionS: Math.round(pos),
      durationS: Math.round(c.durationS),
      quality: c.quality,
      updatedAt: c.receivedAt,
    };
  }

  listeningPort(): number | null {
    const a = this.server && (this.server.address() as { port?: number } | null);
    return a && a.port ? a.port : null;
  }

  close(): void {
    if (this.server) this.server.close();
    this.server = null;
  }

  private ensureServer(): void {
    if (this.server || this.failed) return;
    const server = http.createServer((req, res) => {
      const path = (req.url || "").split("?")[0];
      if (req.method !== "GET" || (path !== "/status" && path !== "/v1/status")) {
        res.writeHead(404, { "Content-Type": "text/plain" });
        res.end("not found");
        return;
      }
      const body = JSON.stringify(this.snapshot());
      res.writeHead(200, {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
        "Access-Control-Allow-Origin": "*",
      });
      res.end(body);
    });
    server.on("error", (e: Error) => {
      // port taken (another copy of the service): no status endpoint, playback is not affected
      console.log("service: status endpoint unavailable: " + e.message);
      this.failed = true;
      this.server = null;
    });
    server.listen(this.port, this.host);
    this.server = server;
  }
}

let shared: NowPlayingStatus | null = null;
export function getStatus(): NowPlayingStatus {
  if (!shared) shared = new NowPlayingStatus();
  return shared;
}
