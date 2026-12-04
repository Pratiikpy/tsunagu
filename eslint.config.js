import js from "@eslint/js";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["**/dist/**", "**/node_modules/**", "**/pkg/**", "**/.next/**", "apps/web/public/pocket/**", "**/rust/**"] },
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
);
