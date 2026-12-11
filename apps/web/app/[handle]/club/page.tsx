import { postAccess, postCount, postsFor } from "@/lib/club-posts";
import { ClubPosts } from "./ClubPosts";
import { blockMetadata } from "@/lib/page-previews";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { memberCount, membershipBlock, memberView, listMembershipBlocks } from "@/lib/memberships";
import { currentUser, pocketSettings, rp } from "@/lib/server";
import { findCreator } from "../data";
import { resolveBlockRef } from "@/lib/short-ref";
import { ClubView } from "./ClubView";
import { hasPocket } from "@/lib/fan";

type Props = { params: Promise<{ handle: string }>; searchParams: Promise<{ b?: string }> };

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const [{ handle }, { b: ref }] = await Promise.all([params, searchParams]);
  return blockMetadata(handle, ref, "club");
}

/** A club: join (F_Club), member (F_ClubJoined), or renew this month (F_ClubRenew). */
export default async function ClubPage({ params, searchParams }: Props) {
  const c = await findCreator((await params).handle);
  if (!c) notFound();
  // A shared link may carry a short reference instead of the full id (QA visual audit #26).
  const b = await resolveBlockRef(c.id, (await searchParams).b);
  if (b === null) notFound();
  // A link without a block (tsunagu/name/club) opens the creator's first one, as the treat link does.
  if (!b) {
    const first = (await listMembershipBlocks(c.id, { liveOnly: true }))[0];
    if (first) redirect(`/${c.handle}/club?b=${first.id}`);
    notFound();
  }
  const block = b ? await membershipBlock(b) : null;
  if (!block || block.userId !== c.id || block.status !== "live") notFound();
  const user = await currentUser();
  const member = user ? await memberView(user.id, block.id) : null;
  // Members-only posts (ADR-195), read on the server for whoever may read them.
  const access = await postAccess(block.id, user?.id ?? null);
  return (
    <div className={`phone theme-${c.theme}`}>
      <ClubView asset={block.asset} handle={c.handle} name={c.name} blockId={block.id} title={block.title} price={block.config.price.toString()} perks={[...block.config.perks]}
        description={block.config.description} members={await memberCount(block.id)} member={member} signedIn={Boolean(user)} hasPocket={user ? await hasPocket(user.id) : false} isCreator={user?.id === c.id}
        settings={pocketSettings} rpId={rp.id} />
      <ClubPosts blockId={block.id} posts={await postsFor(block.id, access)} access={access} count={await postCount(block.id)} creatorName={c.name} />
    </div>
  );
}
