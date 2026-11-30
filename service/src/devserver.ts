// Desktop dev bridge: static app files + POST /api/<method> → the same handlers the TV service runs + /v/ proxy.
// Bundled by scripts/dev.mjs into dist-dev/service-dev.cjs (modern Node, no webos-service).
import * as fs from "fs";
import * as http from "http";
import * as path from "path";
import { dispatch, sharedProxy } from "./handlers";
import { setCaBundleFile } from "./net/http";

export interface DevServerOptions {
  root: string; // directory with index.html (dist-dev/app)
  port?: number; // default 5173
  host?: string; // listen address; default env JUTSU_DEV_HOST or 127.0.0.1
  caFile?: string; // optional CA bundle (desktop Node has current roots; normally unset)
  log?: (line: string) => void;
}

const MIME: { [ext: string]: string } = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".ico": "image/x-icon",
  ".map": "application/json",
};

function readBody(req: http.IncomingMessage, limit: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (c: Buffer) => {
      size += c.length;
      if (size > limit) {
        reject(new Error("body too large"));
        req.destroy();
      } else chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

function sendJson(res: http.ServerResponse, status: number, body: unknown): void {
  const text = JSON.stringify(body);
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(text);
}

function serveStatic(root: string, urlPath: string, res: http.ServerResponse): void {
  let rel: string;
  try {
    rel = decodeURIComponent(urlPath.split("?")[0]);
  } catch {
    res.writeHead(400);
    res.end();
    return;
  }
  let file = path.join(root, path.normalize(rel));
  if (file.indexOf(root) !== 0) {
    res.writeHead(403);
    res.end();
    return;
  }
  if (rel.charAt(rel.length - 1) === "/") file = path.join(file, "index.html");
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) {
      // SPA fallback for extension-less routes
      if (!path.extname(rel)) return serveStatic(root, "/index.html", res);
      res.writeHead(404);
      res.end("not found");
      return;
    }
    res.writeHead(200, {
      "Content-Type": MIME[path.extname(file).toLowerCase()] || "application/octet-stream",
      "Content-Length": String(st.size),
      "Cache-Control": "no-store",
    });
    fs.createReadStream(file).pipe(res);
  });
}

export function startDevServer(opts: DevServerOptions): Promise<http.Server> {
  const root = path.resolve(opts.root);
  const port = opts.port || 5173;
  const log = opts.log || ((l: string) => console.log(l));
  if (opts.caFile) setCaBundleFile(opts.caFile);
  const server = http.createServer((req, res) => {
    const url = req.url || "/";
    const api = /^\/api\/([A-Za-z]+)$/.exec(url.split("?")[0]);
    if (api) {
      if (req.method !== "POST")
        return sendJson(res, 405, { ok: false, code: "bad_request", message: "POST only" });
      readBody(req, 1024 * 1024).then(
        (text) => {
          let params: unknown = {};
          try {
            params = text ? JSON.parse(text) : {};
          } catch {
            return sendJson(res, 400, { ok: false, code: "bad_request", message: "invalid JSON" });
          }
          const t0 = Date.now();
          dispatch(api[1], params).then((reply) => {
            log("api " + api[1] + " -> " + (reply.ok ? "ok" : reply.code) + " " + (Date.now() - t0) + " ms");
            sendJson(res, 200, reply);
          });
        },
        (e: Error) => sendJson(res, 413, { ok: false, code: "bad_request", message: e.message }),
      );
      return;
    }
    if (url.indexOf("/v/") === 0 || url.indexOf("/img?") === 0) return sharedProxy.handle(req, res);
    serveStatic(root, url, res);
  });
  return new Promise((resolve, reject) => {
    server.on("error", reject);
    // loopback by default: the dev API drives a real jut.su account; JUTSU_DEV_HOST=0.0.0.0 opens it on purpose
    server.listen(port, opts.host || process.env.JUTSU_DEV_HOST || "127.0.0.1", () => resolve(server));
  });
}
