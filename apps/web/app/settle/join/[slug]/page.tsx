import type { Metadata } from "next";
import { eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import { ledgers } from "@tsunagu/db";
import { currentUser, db } from "@/lib/server";
import { JoinTab } from "./JoinTab";

export const metadata: Metadata = { title: "Join a tab", robots: { index: false } };

export default async function JoinTabPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  if (!/^[A-Za-z0-9_-]{16}$/.test(slug)) notFound();
  const [l] = await db.select({ title: ledgers.title }).from(ledgers).where(eq(ledgers.inviteSlug, slug));
  if (!l) notFound();
  const user = await currentUser();
  return <div className="phone"><JoinTab slug={slug} title={l.title} signedIn={Boolean(user)} /></div>;
}
