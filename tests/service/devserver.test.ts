import type * as http from "http";
import { afterEach, describe, expect, it } from "vitest";
import { startDevServer } from "../../service/src/devserver";

let server: http.Server | null = null;
afterEach(async () => {
  const s = server;
  server = null;
  delete process.env.JUTSU_DEV_HOST;
  if (s) await new Promise<void>((r) => s.close(() => r()));
});

const addr = (s: http.Server): string => (s.address() as { address: string }).address;

describe("dev server", () => {
  it("listens on loopback only by default", async () => {
    server = await startDevServer({
      root: ".",
      port: 45173 + Math.floor(Math.random() * 1000),
      log: () => undefined,
    });
    expect(addr(server)).toBe("127.0.0.1");
  });

  it("JUTSU_DEV_HOST overrides the address", async () => {
    process.env.JUTSU_DEV_HOST = "0.0.0.0";
    server = await startDevServer({
      root: ".",
      port: 45173 + Math.floor(Math.random() * 1000),
      log: () => undefined,
    });
    expect(addr(server)).toBe("0.0.0.0");
  });
});
