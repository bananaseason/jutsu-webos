import { defineConfig } from "vitest/config";

export default defineConfig({
  esbuild: { jsx: "automatic", jsxImportSource: "preact" },
  define: { __DEV__: "true", __APP_VERSION__: JSON.stringify("0.0.0-test") },
  test: {
    globals: true,
    include: ["tests/**/*.test.{ts,tsx}"],
    environmentMatchGlobs: [["tests/app/**", "jsdom"]],
    environmentOptions: { jsdom: { url: "http://localhost/" } },
  },
});
