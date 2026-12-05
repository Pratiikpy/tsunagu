import { NextResponse, type NextRequest } from "next/server";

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
  { prefix: "/api/handles/", perMinute: 60 },
  { prefix: "/api/x/", perMinute: 60 },
  // The stream overlay polls every few seconds; a little headroom for a reload.
  { prefix: "/api/overlay/", perMinute: 40 },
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

/**
 * The client's address. Forwarded headers are trusted only behind our own reverse proxy
 * (TRUST_PROXY_HEADERS=1), since anyone can send them; otherwise every request counts as one client.
 */
function clientAddress(request: NextRequest): string {
  if (process.env.TRUST_PROXY_HEADERS !== "1") return "direct";
  return request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || request.headers.get("x-real-ip") || "direct";
}

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const method = request.method.toUpperCase();
  const mutating = method !== "GET" && method !== "HEAD" && method !== "OPTIONS";

  if (pathname.startsWith("/api/")) {
    if (mutating) {
      const origin = request.headers.get("origin");
      const site = request.headers.get("sec-fetch-site");
      if ((origin && origin !== request.nextUrl.origin) || site === "cross-site") {
        return NextResponse.json({ error: "Requests that change something must come from Tsunagu itself" }, { status: 403 });
      }
    }
    const rule = LIMITS.find((l) => pathname.startsWith(l.prefix));
    if (rule && limited(`${rule.prefix}|${clientAddress(request)}`, rule.perMinute, Date.now())) {
      return NextResponse.json({ error: "Too many requests. Wait a minute and try again." }, { status: 429, headers: { "retry-after": "60" } });
    }
    return NextResponse.next();
  }

  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const dev = process.env.NODE_ENV === "development";
  const https = request.nextUrl.protocol === "https:";
  const embed = pathname.startsWith("/embed/");
  const csp = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic' 'wasm-unsafe-eval'${dev ? " 'unsafe-eval'" : ""}`,
    // React style attributes are inline; styles cannot run code, so they are allowed.
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' blob: data:",
    "media-src 'self' blob:",
    "font-src 'self'",
    "connect-src 'self' blob:",
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    // Only the embed cards may be framed, and they open the real page in a new tab to pay.
    embed ? "frame-ancestors *" : "frame-ancestors 'none'",
    ...(https ? ["upgrade-insecure-requests"] : []),
  ].join("; ");

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", csp);
  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set("Content-Security-Policy", csp);
  return response;
}

export const config = {
  // Pages and API routes; not Next's static files, images or fonts.
  matcher: ["/((?!_next/static|_next/image|favicon.ico|art/|pocket/).*)"],
};
