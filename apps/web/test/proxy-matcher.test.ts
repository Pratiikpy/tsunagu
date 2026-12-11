import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * Which paths reach proxy.ts (audit 06 follow-up, N1). The matcher is compiled exactly as Next.js
 * compiles it at build time. The three encrypted-file uploads must skip the proxy, because Next.js
 * copies a proxied body in memory and cuts it at 10 MB; every other API route, chapter and unlock
 * buys and keys included, must still pass through it for its origin check and rate limits.
 */
const require = createRequire(import.meta.url);
const { getMiddlewareMatchers } = require("next/dist/build/analysis/get-page-static-info.js") as {
  getMiddlewareMatchers: (m: string[], c: Record<string, unknown>) => Array<{ regexp: string }>;
};
const source = readFileSync(new URL("../proxy.ts", import.meta.url), "utf8");
const literal = /matcher: \[("[^"]+")\]/.exec(source)?.[1];
const matcher = literal ? (JSON.parse(literal) as string) : "";
const re = new RegExp(getMiddlewareMatchers([matcher], {})[0]?.regexp ?? "^$");

describe("the proxy's matcher", () => {
  it("is a string literal in proxy.ts", () => {
    expect(matcher).toMatch(/^\/\(\(\?!/);
  });
  it("keeps the encrypted-file uploads out of the proxy", () => {
    for (const p of ["/api/unlocks/0f8c2a4e-1111-4222-8333-944455556666/asset", "/api/metered/0f8c2a4e-1111-4222-8333-944455556666/chapters",
      "/api/asks/0f8c2a4e-1111-4222-8333-944455556666/delivery", "/api/clubs/0f8c2a4e-1111-4222-8333-944455556666/files"]) expect(re.test(p), p).toBe(false);
  });
  it("sends every other route through it, including the money routes beside the uploads", () => {
    for (const p of ["/api/unlocks/abc/buy", "/api/unlocks/abc/key", "/api/unlocks/asset/abc", "/api/metered/abc/chapters/0/buy",
      "/api/metered/abc/chapters/0/key", "/api/asks/abc/delivery-key", "/api/clubs/abc/files/def", "/api/clubs/abc/files/def/key", "/api/clubs/abc/posts", "/api/asks/abc/answer", "/api/images", "/api/hub/tenant",
      "/api/auth/login/options", "/api/me/step-up/verify", "/pocket/out", "/home", "/", "/hana/unlock"]) expect(re.test(p), p).toBe(true);
  });
  it("still skips static files", () => {
    for (const p of ["/_next/static/x.js", "/art/x.svg", "/pocket/tsunagu_pocket_wasm_bg.wasm"]) expect(re.test(p), p).toBe(false);
  });
});
