import { blockMetadata } from "@/lib/page-previews";
import { isBlockedFromRequests, requestFeedbackTally } from "@/lib/request-safety";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { and, eq, inArray, isNotNull, isNull, or, sql } from "drizzle-orm";
import { bookableSlots } from "@tsunagu/core";
import { asks, campaigns } from "@tsunagu/db";
import { listAskBlocks } from "@/lib/blocks";
import { currentUser, db, pocketSettings, rp } from "@/lib/server";
import { findCreator } from "../data";
import { AskForm } from "./AskForm";
import { resolveBlockRef } from "@/lib/short-ref";
import { CreatorAvatar } from "../../_ui/CreatorAvatar";
import { hasPocket } from "@/lib/fan";

type Props = { params: Promise<{ handle: string }>; searchParams: Promise<{ b?: string }> };

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const [{ handle }, { b: ref }] = await Promise.all([params, searchParams]);
  return blockMetadata(handle, ref, "ask");
}

/** Times of a booking block nobody holds now (the same rule the server applies when booking). */
async function freeSlots(blockId: string, slots: string[]): Promise<string[]> {
  if (slots.length === 0) return [];
  const taken = await db.select({ at: asks.slotAt }).from(asks).innerJoin(campaigns, eq(asks.campaignId, campaigns.id))
    .where(and(eq(asks.blockId, blockId), isNotNull(asks.slotAt), isNull(asks.declinedAt),
      inArray(campaigns.status, ["open", "filled", "settling", "complete", "partial"]),
      or(isNotNull(asks.paymentRequestId), sql`${asks.createdAt} > now() - interval '15 minutes'`)));
  const busy = new Set(taken.map((t) => t.at?.toISOString()));
  return slots.filter((s) => !busy.has(s));
}

/** Ask a question, commission a piece or book a session (design board F_Ask). */
export default async function AskPage({ params, searchParams }: Props) {
  const c = await findCreator((await params).handle);
  if (!c) notFound();
  // A shared link may carry a short reference instead of the full id (QA visual audit #26).
  const b = await resolveBlockRef(c.id, (await searchParams).b);
  if (b === null) notFound();
  const live = await listAskBlocks(c.id, { liveOnly: true });
  // A link without a block (tsunagu/name/ask) opens her question block, else her first request block.
  if (!b) {
    const first = live.find((x) => x.config.kind === "question") ?? live[0];
    if (first) redirect(`/${c.handle}/ask?b=${first.id}`);
    notFound();
  }
  const block = live.find((x) => x.id === b);
  if (!block) notFound();
  const user = await currentUser();
  const slots = block.config.kind === "booking" ? await freeSlots(block.id, bookableSlots(block.config, Date.now())) : [];
  // What earlier askers said (ADR-226), and whether this person may ask at all.
  const tally = await requestFeedbackTally(c.id);
  const blocked = user && user.id !== c.id ? await isBlockedFromRequests(c.id, user.id) : false;
  return (
    <div className={`phone sheet-page theme-${c.theme}`} style={{ background: "var(--yuzu-light)" }}>
      <div className="sheet-backdrop">
        <span className="scene-pattern" style={{ backgroundImage: "url(/art/boardfask-bg.svg)", opacity: 0.5 }} />
        {/* A booking shows a calendar and a clock; a question or a commission, the letter and its question mark. */}
        <img src={block.config.kind === "booking" ? "/art/boardfbook-1.svg" : "/art/boardfask-1.svg"} alt="" style={{ height: 290 }} />
      </div>
      <section className="sheet ask-sheet">
        <div className="sheet-avatar"><CreatorAvatar avatar={c.avatar} label={`${c.name}'s picture`} /></div>
        {tally.total > 0 && <p className="sub" data-testid="ask-feedback-tally" style={{ margin: "0 0 8px", textAlign: "center" }}>{tally.helpful} of {tally.total} {tally.total === 1 ? "person" : "people"} who got a reply from {c.name} found it helpful</p>}
        {blocked ? (
          <div className="card" data-testid="ask-blocked-notice" style={{ gap: 6 }}><strong>{c.name} isn&apos;t taking requests from you</strong><span className="sub">You can still visit the page and support {c.name} in other ways.</span></div>
        ) : <AskForm handle={c.handle} name={c.name} blockId={block.id} title={block.title} price={block.config.price.toString()} asset={block.asset} days={block.config.daysToAnswer}
        kind={block.config.kind} sessionMinutes={block.config.sessionMinutes} slots={slots}
        signedIn={Boolean(user)} hasPocket={user ? await hasPocket(user.id) : false} isCreator={user?.id === c.id} settings={pocketSettings} rpId={rp.id} />}
      </section>
    </div>
  );
}
