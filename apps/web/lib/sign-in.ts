import "server-only";
import { headers } from "next/headers";
import { safeReturnTo } from "@tsunagu/core";

/**
 * Where a signed-out visitor to a signed-in page is sent: the sign-in page, with the page they asked
 * for as `next`, so they land there afterwards. A push tapped while signed out (`/money/waiting`,
 * `/home/orders/<id>`) used to land on Home (QA area F, E1). The path comes from the proxy
 * (`x-tsunagu-path`) and is accepted only as a path on this site (`safeReturnTo`).
 */
export async function signInPath(): Promise<string> {
  const wanted = safeReturnTo((await headers()).get("x-tsunagu-path"));
  return wanted && wanted !== "/signin" && !wanted.startsWith("/signin?") ? `/signin?next=${encodeURIComponent(wanted)}` : "/signin";
}
