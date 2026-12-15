/**
 * The origin a same-site request comes from. Behind a proxy or tunnel the server sees its own local
 * address (`http://localhost:3100`) while the browser sends the public one, so a check against the
 * request URL alone refuses every real visitor. The configured site origin (`RP_ORIGIN`, which
 * passkeys are already bound to) is accepted as well; anything else is still compared with the
 * request's own origin.
 */
export function selfOriginFor(requestOrigin: string, sentOrigin: string | null, siteOrigin = process.env.RP_ORIGIN): string {
  const site = siteOrigin?.trim().replace(/\/+$/, "");
  return site && sentOrigin === site ? site : requestOrigin;
}
