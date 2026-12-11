import "server-only";
import { eq } from "drizzle-orm";
import { campaigns } from "@tsunagu/db";
import { invoiceBySlug } from "./invoices";
import { resolveCampaignRef } from "./short-ref";
import { db } from "./server";
import { findCreator } from "../app/[handle]/data";

/** What a sign-up or pocket set-up was started from, in words, so the way back can name it. */
export interface ReturnPlace {
  /** The creator it belongs to, when there is one ("Mika"). */
  creator: string | null;
  /** The thing itself, as a fan would say it: "Mika's treat", "Mika's group order", "the Osaka trip tab". */
  what: string;
  /** What the fan was doing there: "send a treat", "join", "buy", "pay". */
  verb: string;
}

const KIND: Record<string, { what: string; verb: string }> = {
  treat: { what: "treat", verb: "send a treat" },
  shop: { what: "shop", verb: "buy" },
  unlock: { what: "unlock", verb: "unlock it" },
  club: { what: "club", verb: "join" },
  listen: { what: "story", verb: "listen" },
  ask: { what: "question box", verb: "ask" },
  order: { what: "group order", verb: "join" },
  wall: { what: "thank-you wall", verb: "send a treat" },
};

/**
 * The place a safe `next` path points at (`safeReturnTo` already checked it), or null when it is not
 * a fan's place (Home, Settings, an unknown path). Reads only public facts: a creator's name and a
 * bill's issuer, which anyone holding the link already sees.
 */
export async function describeReturn(next: string | null): Promise<ReturnPlace | null> {
  if (!next) return null;
  const path = next.split("?")[0] ?? "";
  const parts = path.split("/").filter(Boolean);
  if (parts[0] === "bill" && parts[1]) {
    const bill = await invoiceBySlug(parts[1]).catch(() => null);
    return bill ? { creator: bill.issuerName, what: `${bill.issuerName}'s bill`, verb: "pay" } : { creator: null, what: "the bill", verb: "pay" };
  }
  if (parts[0] === "settle" && parts[1] === "join") return { creator: null, what: "the shared tab", verb: "join" };
  const reserved = new Set(["home", "pocket", "money", "start", "signin", "look", "settle", "clubs", "help", "fees", "r", "asks", "shop-orders"]);
  if (!parts[0] || reserved.has(parts[0])) return null;
  const creator = await findCreator(parts[0].toLowerCase());
  if (!creator) return null;
  const kind = parts[1] ? KIND[parts[1]] : undefined;
  if (parts[1] === "order" && parts[2]) {
    // A group order or a goal: which one, so the way back names it.
    const id = await resolveCampaignRef(creator.id, parts[2]).catch(() => null);
    const [c] = id ? await db.select({ kind: campaigns.kind }).from(campaigns).where(eq(campaigns.id, id)) : [];
    return c?.kind === "goal" ? { creator: creator.name, what: `${creator.name}'s goal`, verb: "hold a share" } : { creator: creator.name, what: `${creator.name}'s group order`, verb: "join" };
  }
  return kind
    ? { creator: creator.name, what: `${creator.name}'s ${kind.what}`, verb: kind.verb }
    : { creator: creator.name, what: `${creator.name}'s page`, verb: "pay" };
}
