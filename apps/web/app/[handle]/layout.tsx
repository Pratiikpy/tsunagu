import type { ReactNode } from "react";
import { headers } from "next/headers";
import { currentUser } from "@/lib/server";
import { countVisit } from "@/lib/visits";
import { findCreator } from "./data";

/**
 * Every public page of a creator counts toward her Stats: the page itself and the links she shares
 * (an order, the treat jar, the shop, a question, the wall). Counting only the bare page showed
 * "0 page visits" to a creator who shared her group order on X (QA area F, finding 5). `countVisit`
 * still leaves out link prefetches, bots and the creator's own visits.
 */
export default async function CreatorLayout({ children, params }: { children: ReactNode; params: Promise<{ handle: string }> }) {
  const creator = await findCreator((await params).handle);
  if (creator) void countVisit(creator.id, (await currentUser())?.id ?? null, await headers());
  return children;
}
