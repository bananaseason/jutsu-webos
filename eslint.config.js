// Lint for the old engines of webOS 4.x: Chromium 53 (web app) and Node 8 (JS service).
// esbuild lowers *syntax* (async/await, ?., ??, spread) to the targets, but not built-ins or RegExp features,
// so those are banned here (ES2017+ built-ins, named groups, lookbehind, the s flag, ...).
import js from "@eslint/js";
import tseslint from "typescript-eslint";
import esx from "eslint-plugin-es-x";
import globals from "globals";

const loweredSyntax = Object.fromEntries(
  [
    "no-async-functions",
    "no-async-iteration",
    "no-trailing-function-commas",
    "no-rest-spread-properties",
    "no-optional-chaining",
    "no-nullish-coalescing-operators",
    "no-optional-catch-binding",
    "no-logical-assignment-operators",
    "no-numeric-separators",
    "no-class-fields",
    "no-class-instance-fields",
    "no-class-private-fields",
    "no-class-private-methods",
    "no-class-static-fields",
    "no-exponential-operators",
  ].map((rule) => [`es-x/${rule}`, "off"]),
);

export default tseslint.config(
  {
    ignores: [
      "dist/**",
      "dist-dev/**",
      "node_modules/**",
      "coverage/**",
      "**/*.min.js",
      "app/public/**",
      ".review/**",
      ".shots/**",
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ["app/src/**/*.{ts,tsx}", "service/src/**/*.ts", "shared/**/*.ts"],
    plugins: { "es-x": esx },
    rules: {
      ...esx.configs["flat/restrict-to-es2016"].rules,
      ...loweredSyntax,
      // Object.entries / Object.values / padStart are ES2017 and missing in Chromium 53
      "es-x/no-regexp-named-capture-groups": "error",
      "es-x/no-regexp-lookbehind-assertions": "error",
      "es-x/no-regexp-s-flag": "error",
      "es-x/no-regexp-unicode-property-escapes": "error",
    },
  },
  {
    files: ["app/src/**/*.{ts,tsx}"],
    languageOptions: { globals: { ...globals.browser } },
  },
  {
    files: ["service/src/**/*.ts", "scripts/**/*.{js,mjs,ts}", "tests/**/*.ts", "*.js", "*.mjs"],
    languageOptions: { globals: { ...globals.node } },
  },
  {
    rules: {
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
    },
  },
);
