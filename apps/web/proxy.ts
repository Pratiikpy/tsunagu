import { NextResponse, type NextRequest } from "next/server";
import { clientAddressFrom, CROSS_SITE_REFUSAL, isCrossSiteMutation } from "@tsunagu/core";
import { selfOriginFor } from "./lib/site-origin";
import { independentRpcOrigin } from "./lib/independent-rpc";

/**
 * Every request passes here first (Next.js proxy). It applies three protections from
 * docs/SECURITY.md §3.5:
 *
 * 1. A strict Content Security Policy with a fresh nonce per page: only Next's own scripts (and the
 *    pocket's WASM) run, so an injected script cannot read the pocket's keys from IndexedDB.
 * 2. Cross-site request forgery: a request that changes something must come from this site. A
 *    browser always sends Origin on such requests; a mismatched one is refused.
 * 3. Rate limits on the endpoints a stranger can hammer without an account (sign-in, handle checks,
 *    the apps API quote), per client address. One server process keeps the counts; several
 *    processes behind a load balancer need a shared store (stated in docs/SECURITY.md §4).
 */

const LIMITS: Array<{ prefix: string; perMinute: number }> = [
  { prefix: "/api/auth/", perMinute: 30 },
  // No trailing slash: "/api/handles?h=" is the check strangers can hammer (QA area G). Names are
  // public anyway (every page is at /<name>), so the limit only stops a flood: one address is often
  // a whole café, event or office behind one router, each person checking as they type.
  { prefix: "/api/handles", perMinute: 240 },
  // Reading an order calls the shared hub; a person's own pocket reads a few at a time.
  { prefix: "/api/campaigns/", perMinute: 120 },
  { prefix: "/api/x/", perMinute: 60 },
  // Lightning checkouts need no account (PLAN 10.1); the fan's page reads its status every few seconds.
  { prefix: "/api/lightning", perMinute: 60 },
  // The stream overlay polls every few seconds; a little headroom for a reload.
  { prefix: "/api/overlay/", perMinute: 40 },
  // Link previews render a picture per request; chat apps fetch each link a few times (ADR-197).
  { prefix: "/api/og", perMinute: 60 },
  // A refund asks the hub for an invoice; a person sends a handful at most (ADR-190).
  { prefix: "/api/refunds", perMinute: 20 },
  // Codes by email: a person asks for a few, never dozens (ADR-196).
  { prefix: "/api/me/email", perMinute: 10 },
];
const WINDOW_MS = 60_000;
const hits = new Map<string, { start: number; count: number }>();

function limited(key: string, perMinute: number, now: number): boolean {
  const h = hits.get(key);
  if (!h || now - h.start >= WINDOW_MS) {
    hits.set(key, { start: now, count: 1 });
    if (hits.size > 50_000) for (const [k, v] of hits) if (now - v.start >= WINDOW_MS) hits.delete(k);
    return false;
  }
  h.count += 1;
  return h.count > perMinute;
}

/** The client's address for rate limits (see clientAddressFrom in @tsunagu/core). */
function clientAddress(request: NextRequest): string {
  return clientAddressFrom(request.headers.get("x-forwarded-for"), process.env.TRUST_PROXY_HEADERS);
}
/**
 * The same path with its handle in lowercase, or null when it already is (or has none). A handle is
 * the first part of a public page's path (`/Hana/wall`), or the second of an embed card or a stream
 * overlay (`/embed/Hana/…`). QA area B: `/BCMXEBO1VY` said "There's no page" for a page that exists.
 */
function canonicalHandlePath(pathname: string): string | null {
  const parts = pathname.split("/");
  const at = parts[1] === "embed" || parts[1] === "overlay" ? 2 : 1;
  const part = parts[at];
  if (!part || !/^[A-Za-z0-9_]{3,30}$/.test(part) || part === part.toLowerCase()) return null;
  return parts.map((p, i) => (i === at ? p.toLowerCase() : p)).join("/");
}

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const method = request.method.toUpperCase();

  if (pathname.startsWith("/api/")) {
    if (isCrossSiteMutation({ method, origin: request.headers.get("origin"), secFetchSite: request.headers.get("sec-fetch-site"), selfOrigin: selfOriginFor(request.nextUrl.origin, request.headers.get("origin")) })) {
      return NextResponse.json({ error: CROSS_SITE_REFUSAL }, { status: 403 });
    }
    const rule = LIMITS.find((l) => pathname.startsWith(l.prefix));
    if (rule && limited(`${rule.prefix}|${clientAddress(request)}`, rule.perMinute, Date.now())) {
      return NextResponse.json({ error: "Too many requests. Wait a minute and try again." }, { status: 429, headers: { "retry-after": "60" } });
    }
    return NextResponse.next();
  }

  // Handles are lowercase, but people type and share them with capitals: send those to the page.
  const canonical = method === "GET" || method === "HEAD" ? canonicalHandlePath(pathname) : null;
  if (canonical) {
    const url = request.nextUrl.clone();
    url.pathname = canonical;
    return NextResponse.redirect(url, 308);
  }

  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const dev = process.env.NODE_ENV === "development";
  const https = request.nextUrl.protocol === "https:";
  const embed = pathname.startsWith("/embed/");
  // The desktop builder shows the creator's public page in a frame on Tsunagu's own origin.
  const preview = request.nextUrl.searchParams.get("preview") === "1" && /^\/[a-z0-9_]{3,30}$/.test(pathname);
  const independent = independentRpcOrigin();
  const csp = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic' 'wasm-unsafe-eval'${dev ? " 'unsafe-eval'" : ""}`,
    // React style attributes are inline; styles cannot run code, so they are allowed.
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' blob: data:",
    "media-src 'self' blob:",
    "font-src 'self'",
    // The pocket also checks chain reads against an independent public node (lib/independent-rpc.ts).
    `connect-src 'self' blob:${independent ? ` ${independent}` : ""}`,
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    // Only the embed cards may be framed by other sites (they open the real page in a new tab to
    // pay); a public page's builder preview only by Tsunagu itself.
    embed ? "frame-ancestors *" : preview ? "frame-ancestors 'self'" : "frame-ancestors 'none'",
    ...(https ? ["upgrade-insecure-requests"] : []),
  ].join("; ");

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  // The page asked for, so a signed-out visit (a tapped push, a shared link) returns there after signing in.
  requestHeaders.set("x-tsunagu-path", `${pathname}${request.nextUrl.search}`);
  requestHeaders.set("Content-Security-Policy", csp);
  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set("Content-Security-Policy", csp);
  return response;
}

export const config = {
  // Pages and API routes; not Next's static files, images or fonts.
  // The pocket's WASM files are static and skip the proxy; the pocket's pages (/pocket/add, /out,
  // /held) do not: they are where keys are used, so they get the same headers as every page.
  // The four encrypted-file uploads skip it too: Next.js copies a proxied request body in memory
  // and cuts it at `proxyClientMaxBodySize` (10 MB), which silently truncated larger files. Those
  // routes check the origin themselves (lib/upload-guard.ts) and stream the body under their own cap.
  // A literal, as Next.js reads it at build time; test/proxy-matcher.test.ts checks which paths it sends through.
  matcher: ["/((?!_next/static|_next/image|favicon.ico|art/|pocket/tsunagu_pocket_wasm|api/unlocks/[^/]+/asset$|api/metered/[^/]+/chapters$|api/asks/[^/]+/delivery$|api/clubs/[^/]+/files$).*)"],
};
