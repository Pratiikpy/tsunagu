import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { memberCount, membershipBlock, memberView, listMembershipBlocks } from "@/lib/memberships";
import { currentUser, pocketSettings, rp } from "@/lib/server";
import { findCreator } from "../data";
import { ClubView } from "./ClubView";

type Props = { params: Promise<{ handle: string }>; searchParams: Promise<{ b?: string }> };

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const [c, { b }] = await Promise.all([findCreator((await params).handle), searchParams]);
  const block = b ? await membershipBlock(b) : null;
  return { title: c && block ? `Join ${block.title}` : "Not found" };
}

/** A club: join (F_Club), member (F_ClubJoined), or renew this month (F_ClubRenew). */
export default async function ClubPage({ params, searchParams }: Props) {
  const c = await findCreator((await params).handle);
  if (!c) notFound();
  const { b } = await searchParams;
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
  return (
    <div className={`phone theme-${c.theme}`}>
      <ClubView asset={block.asset} handle={c.handle} name={c.name} blockId={block.id} title={block.title} price={block.config.price.toString()} perks={[...block.config.perks]}
        description={block.config.description} members={await memberCount(block.id)} member={member} signedIn={Boolean(user)} isCreator={user?.id === c.id}
        settings={pocketSettings} rpId={rp.id} />
    </div>
  );
}
