import { createHash } from "node:crypto";

/**
 * Short references for the links a creator shares (QA visual audit #26): `/hana/shop?b=k7m2q9x`
 * instead of a 36-character id. A reference is the start of a hash of the id, so nothing is stored
 * and every existing link with the full id keeps working. It is read only among one creator's own
 * blocks or orders, where seven characters (35 bits) make a clash vanishingly unlikely; if one ever
 * happens the reference grows until it is unique for her.
 */
const ALPHABET = "0123456789abcdefghjkmnpqrstvwxyz";
const MIN_LENGTH = 7;
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const REF = /^[0-9a-hjkmnp-tv-z]{7,20}$/;

function encoded(id: string): string {
  const digest = createHash("sha256").update(`tsunagu-ref:${id}`).digest();
  let out = "";
  let bits = 0;
  let value = 0;
  for (const byte of digest) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5 && out.length < 20) {
      out += ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  return out;
}

/** The shortest reference to `id` that no other id in `among` shares. */
export function shortRefAmong(id: string, among: readonly string[]): string {
  const mine = encoded(id);
  const others = among.filter((o) => o !== id).map(encoded);
  for (let n = MIN_LENGTH; n < mine.length; n += 1) {
    const ref = mine.slice(0, n);
    if (!others.some((o) => o.startsWith(ref))) return ref;
  }
  return mine;
}

/** The id `ref` names among `ids`: a full id as is, or the one whose reference starts with it (only if unique). */
export function resolveRefAmong(ref: string, ids: readonly string[]): string | null {
  const r = ref.trim().toLowerCase();
  if (UUID.test(r)) return r;
  if (!REF.test(r)) return null;
  const hits = ids.filter((id) => encoded(id).startsWith(r));
  return hits.length === 1 ? (hits[0] as string) : null;
}
