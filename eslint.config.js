import js from "@eslint/js";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["**/dist/**", "**/node_modules/**", "**/pkg/**", "**/.next/**", "**/.next-*/**", "apps/web/public/pocket/**", "**/rust/**", "apps/web/test-results*/**", "apps/web/playwright-report/**", "apps/web/e2e-shots/**", "**/.claude/**"] },
  js.configs.recommended,
  ...tseslint.configs.strict,
  {
    // Tests assert shapes with non-null access after their own expect() calls.
    files: ["**/test/**/*.ts", "**/e2e/**/*.ts"],
    rules: { "@typescript-eslint/no-non-null-assertion": "off" },
  },
  {
    rules: {
      "no-console": "error",
      "@typescript-eslint/no-explicit-any": "error",
    },
  },
  {
    // Operator scripts run in Node and report on the terminal.
    files: ["**/scripts/**/*.mjs", "deploy/**/*.mjs"],
    languageOptions: { globals: { process: "readonly", console: "readonly", URL: "readonly", Buffer: "readonly" } },
    rules: { "no-console": "off" },
  },
  {
    // The service worker runs in the browser's worker scope.
    files: ["apps/web/public/sw.js"],
    languageOptions: { globals: { self: "readonly", URL: "readonly", clients: "readonly" } },
  },
);
