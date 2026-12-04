import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { users } from "@tsunagu/db";
import { db, pocketSettings, rp } from "@/lib/server";
import { TipBlock } from "./TipBlock";

type Props = { params: Promise<{ handle: string }> };

async function creator(handle: string) {
  if (!/^[a-z0-9_]{3,30}$/.test(handle)) return null;
  const [u] = await db.select({ handle: users.handle, displayName: users.displayName, bio: users.bio }).from(users).where(eq(users.handle, handle));
  return u ?? null;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const u = await creator((await params).handle);
  return u ? { title: `${u.displayName || u.handle} on Tsunagu`, description: u.bio || `Support ${u.displayName || u.handle}.` } : { title: "Not found" };
}

export default async function CreatorPage({ params }: Props) {
  const u = await creator((await params).handle);
  if (!u || !u.handle) notFound();
  return (
    <div className="phone">
      <main className="body">
        <p className="lead" style={{ color: "var(--sub)" }}>tsunagu/{u.handle}</p>
        <h1 className="title">{u.displayName || u.handle}</h1>
        {u.bio && <p className="lead">{u.bio}</p>}
        <TipBlock handle={u.handle} name={u.displayName || u.handle} settings={pocketSettings} rpId={rp.id} />
      </main>
    </div>
  );
}
