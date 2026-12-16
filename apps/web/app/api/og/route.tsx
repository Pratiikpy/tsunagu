import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import { eq } from "drizzle-orm";
import { assetOf, formatAmount } from "@tsunagu/core";
import { paymentRequests, receipts, users } from "@tsunagu/db";
import { blockCard } from "@/lib/block-card";
import { campaignView } from "@/lib/campaigns";
import { invoiceBySlug } from "@/lib/invoices";
import { itemBought } from "@/lib/receipt-item";
import { db, log } from "@/lib/server";
import { resolveBlockRef, resolveCampaignRef } from "@/lib/short-ref";
import { findCreator } from "../../[handle]/data";

export const runtime = "nodejs";

/** Tsunagu's paper and ink (globals.css), so a preview looks like the page it opens. */
const PAPER = "#FBF6EE";
const INK = "#3B2F2A";
const SUB = "#7A6A60";
const SAKURA = "#F4B9C4";
const MATCHA = "#BFD8A8";
const CARD = "#FFFFFF";

const SIZE = { width: 1200, height: 630 } as const;

/**
 * The app's own Japanese font, whole (Zen Maru Gothic Bold, OFL, assets/og): its 7,800 glyphs cover
 * kana and the JIS kanji, so a creator named in Japanese draws as her name, not boxes (ADR-197).
 * Read once per server process; the bundled Latin font still draws anything it lacks.
 */
let zen: Promise<Buffer> | null = null;
const zenMaru = () => (zen ??= readFile(join(process.cwd(), "assets/og/ZenMaruGothic-Bold.ttf")));

interface Card {
  kicker: string;
  title: string;
  lines: string[];
  /** 0..1 for a group order or goal's fill bar. */
  progress?: number;
  progressLabel?: string;
  stamp?: string;
  footer: string;
  tint: string;
}

const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

/** The picture itself: a paper card with the page's own words. Satori needs flex on every box with several children. */
function render(c: Card, font: Buffer | null): ImageResponse {
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", background: PAPER, padding: 48, fontFamily: "Zen Maru Gothic, sans-serif" }}>
        <div style={{ flex: 1, display: "flex", flexDirection: "column", background: CARD, borderRadius: 40, border: `6px solid ${INK}`, padding: "48px 56px", position: "relative", boxShadow: `12px 12px 0 ${c.tint}` }}>
          <div style={{ display: "flex", alignItems: "center", gap: 16, color: SUB, fontSize: 30 }}>
            <div style={{ width: 44, height: 44, borderRadius: 22, background: c.tint, border: `4px solid ${INK}`, display: "flex" }} />
            <span>{c.kicker}</span>
          </div>
          <div style={{ display: "flex", marginTop: 28, fontSize: c.title.length > 40 ? 64 : 80, fontWeight: 700, color: INK, lineHeight: 1.08, letterSpacing: -1 }}>{c.title}</div>
          <div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 24 }}>
            {c.lines.map((l, i) => <span key={i} style={{ fontSize: 34, color: i === 0 ? INK : SUB }}>{l}</span>)}
          </div>
          {c.progress !== undefined && (
            <div style={{ display: "flex", flexDirection: "column", gap: 12, marginTop: 28 }}>
              <div style={{ display: "flex", height: 34, borderRadius: 17, background: PAPER, border: `4px solid ${INK}`, overflow: "hidden" }}>
                <div style={{ display: "flex", width: `${Math.max(4, Math.round(c.progress * 100))}%`, background: MATCHA }} />
              </div>
              {c.progressLabel && <span style={{ fontSize: 30, color: INK }}>{c.progressLabel}</span>}
            </div>
          )}
          <div style={{ display: "flex", marginTop: "auto", justifyContent: "space-between", alignItems: "flex-end" }}>
            <span style={{ fontSize: 30, color: SUB }}>{c.footer}</span>
            <span style={{ fontSize: 40, fontWeight: 700, color: INK }}>tsunagu</span>
          </div>
          {c.stamp && (
            <div style={{ position: "absolute", top: 40, right: 48, display: "flex", padding: "10px 22px", borderRadius: 999, border: `4px solid ${INK}`, background: c.tint, fontSize: 30, color: INK, fontWeight: 700 }}>{c.stamp}</div>
          )}
        </div>
      </div>
    ),
    { ...SIZE, headers: { "cache-control": "public, max-age=300, s-maxage=300" }, ...(font ? { fonts: [{ name: "Zen Maru Gothic", data: font, weight: 700 as const, style: "normal" as const }] } : {}) },
  );
}

const SITE: Card = {
  kicker: "Tsunagu", title: "Group orders where nobody's charged until it fills.", tint: SAKURA,
  lines: ["Everyone's money waits in their own pocket and moves only when it fills.", "Tips, a shop and memberships on the same page."],
  footer: "Payments over Fiber on CKB",
};

const SEAL = "#D94F5C";

/**
 * The landing page's closing scene (cat, bunny and sprout tied by one red thread: "tsunagu" means
 * to tie together), framed on the bunny alone as the creator's picture.
 * Read once per process and drawn as images.
 */
interface SiteArt { bunny: string }
let siteArt: Promise<SiteArt> | null = null;
const frame = (svg: string, w: number, h: number, box: string) =>
  `data:image/svg+xml;base64,${Buffer.from(svg.replace(/width="1440" height="480" viewBox="0 0 1440 480"/, `width="${w}" height="${h}" viewBox="${box}"`)).toString("base64")}`;
const loadSiteArt = () => (siteArt ??= readFile(join(process.cwd(), "public/art/v3landing-14.svg"), "utf8").then((svg) => ({
  bunny: frame(svg, 150, 150, "1105 185 150 150"),
})));

const PAPER_PINK = "#F7C9D2";

/** A Tsunagu page as a phone shows it: a group order filling, the visitor's share held. */
function PhoneShot({ bunny }: { bunny: string | null }) {
  const card = { display: "flex", flexDirection: "column" as const, background: CARD, border: `3px solid ${INK}`, borderRadius: 22, padding: "14px 16px", gap: 8, boxShadow: `0 4px 0 ${INK}` };
  return (
    <div style={{ width: 330, height: 640, display: "flex", flexDirection: "column", background: INK, borderRadius: 52, padding: 12 }}>
      <div style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", background: PAPER, borderRadius: 42, padding: "34px 18px 0", gap: 12, overflow: "hidden" }}>
        <div style={{ width: 96, height: 96, borderRadius: 48, border: `4px solid ${INK}`, background: "#FCF0CC", display: "flex", alignItems: "center", justifyContent: "center", overflow: "hidden" }}>
          {bunny && <img src={bunny} width={92} height={92} alt="" />}
        </div>
        <span style={{ fontSize: 26, color: INK }}>Hana&apos;s studio</span>
        <div style={{ ...card, width: "100%" }}>
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: 19, color: INK }}><span>Washi tape set</span><span>20 CKB</span></div>
          <div style={{ display: "flex", height: 16, borderRadius: 8, border: `3px solid ${INK}`, background: PAPER, overflow: "hidden" }}>
            <div style={{ display: "flex", width: "66%", background: MATCHA }} />
          </div>
          <span style={{ fontSize: 16, color: SUB }}>2 of 3 joined · held, not sent</span>
        </div>
        <div style={{ display: "flex", width: "100%", justifyContent: "center", padding: "13px 0", borderRadius: 20, background: SAKURA, border: `3px solid ${INK}`, boxShadow: `0 4px 0 ${INK}`, fontSize: 21, color: INK }}>Hold 20 CKB and join</div>
        <div style={{ ...card, width: "100%", flexDirection: "row", justifyContent: "space-between", fontSize: 19, color: INK }}><span>Send Hana a treat</span><span>♡</span></div>
        <div style={{ ...card, width: "100%", flexDirection: "row", justifyContent: "space-between", fontSize: 19, color: INK }}><span>Members&apos; club</span><span>›</span></div>
      </div>
    </div>
  );
}

/** The site's own card, made like a product's poster: one bold line, the promise, and the product itself. */
function renderSite(font: Buffer | null, art: SiteArt | null): ImageResponse {
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", background: PAPER_PINK, fontFamily: "Zen Maru Gothic, sans-serif", position: "relative", overflow: "hidden" }}>
        <div style={{ width: 700, display: "flex", flexDirection: "column", padding: "60px 0 0 72px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
            <div style={{ width: 34, height: 34, borderRadius: 17, background: CARD, border: `5px solid ${INK}`, display: "flex" }} />
            <span style={{ fontSize: 40, color: INK }}>tsunagu</span>
          </div>
          <div style={{ display: "flex", flexDirection: "column", marginTop: 44, fontSize: 80, color: INK, lineHeight: 1.02, letterSpacing: -3 }}><span>Money that waits</span><span>until everyone&apos;s in.</span></div>
          <div style={{ display: "flex", marginTop: 26, fontSize: 28, color: INK, lineHeight: 1.32, opacity: 0.78, width: 540 }}>Held in each person&apos;s own pocket, never ours. It moves when the group is complete, or it goes back.</div>
          <div style={{ display: "flex", marginTop: 36 }}>
            <div style={{ display: "flex", padding: "14px 30px", borderRadius: 999, background: INK, color: PAPER, fontSize: 28 }}>mytsunagu.online</div>
          </div>
        </div>
        <div style={{ position: "absolute", right: 70, top: 48, display: "flex", transform: "rotate(4deg)" }}>
          <PhoneShot bunny={art?.bunny ?? null} />
        </div>
        <div style={{ position: "absolute", right: 318, top: 70, display: "flex", alignItems: "center", justifyContent: "center", width: 124, height: 124, borderRadius: 62, border: `6px solid ${SEAL}`, color: SEAL, fontSize: 32, transform: "rotate(-12deg)", background: CARD, boxShadow: `inset 0 0 0 4px ${CARD}, inset 0 0 0 7px ${SEAL}` }}>Held</div>
      </div>
    ),
    { ...SIZE, headers: { "cache-control": "public, max-age=300, s-maxage=300" }, ...(font ? { fonts: [{ name: "Zen Maru Gothic", data: font, weight: 700 as const, style: "normal" as const }] } : {}) },
  );
}

const BLOCK_PATH = /^[a-z0-9_]{3,30}$/;
const REF = /^[A-Za-z0-9-]{4,40}$/;
const SLUG = /^[A-Za-z0-9_-]{6,40}$/;

async function cardFor(q: URLSearchParams): Promise<Card | null> {
  const kind = q.get("k");
  const handle = q.get("h") ?? "";
  if (kind === "site") return SITE;
  if (kind === "creator" || kind === "block" || kind === "order") {
    if (!BLOCK_PATH.test(handle)) return null;
    const c = await findCreator(handle);
    if (!c) return null;
    if (kind === "creator") {
      return { kicker: `tsunagu/${c.handle}`, title: cut(c.name, 60), lines: c.bio ? [cut(c.bio, 90)] : ["Support me on Tsunagu."], footer: "Tips, shop, unlocks, clubs and group orders", tint: SAKURA };
    }
    if (kind === "block") {
      const ref = q.get("b") ?? "";
      const id = REF.test(ref) ? await resolveBlockRef(c.id, ref) : null;
      const card = id ? await blockCard(c.id, id) : null;
      if (!card) return null;
      return { kicker: `${c.name} · ${card.label}`, title: cut(card.title, 70), lines: [card.price, ...(card.detail ? [cut(card.detail, 80)] : [])], footer: `tsunagu/${c.handle}`, tint: card.kind === "club" ? SAKURA : MATCHA };
    }
    const ref = q.get("o") ?? "";
    const id = REF.test(ref) ? await resolveCampaignRef(c.id, ref) : null;
    const v = id ? await campaignView(id) : null;
    if (!v || v.kind === "ask") return null;
    const goal = v.kind === "goal" && v.targetAmount !== null;
    const open = (v.status === "open" || v.status === "filled") && Date.parse(v.deadline) > Date.now();
    const progress = goal ? Number((BigInt(v.heldAmount) * 1000n) / (BigInt(v.targetAmount as string) || 1n)) / 1000 : v.target > 0 ? Math.min(1, v.joined / v.target) : 0;
    const deadline = new Date(v.deadline).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
    return {
      kicker: `${v.creatorName} · ${goal ? "goal" : "group order"}`, title: cut(v.title, 70), tint: MATCHA,
      lines: [goal ? `Help reach ${formatAmount(BigInt(v.targetAmount as string), v.assetId)}` : `${formatAmount(BigInt(v.unitPrice), v.assetId)} each · needs ${v.target}`,
        "Your money is held, not sent, until it fills. Otherwise it's yours again."],
      progress: Math.min(1, progress),
      progressLabel: goal ? `${formatAmount(BigInt(v.heldAmount), v.assetId)} held of ${formatAmount(BigInt(v.targetAmount as string), v.assetId)}` : `${v.joined} of ${v.target} joined`,
      stamp: open ? `Closes ${deadline}` : v.status === "complete" || v.status === "settling" ? "Filled" : "Closed",
      footer: `tsunagu/${c.handle}`,
    };
  }
  if (kind === "bill") {
    const slug = q.get("s") ?? "";
    const v = SLUG.test(slug) ? await invoiceBySlug(slug) : null;
    if (!v) return null;
    return { kicker: `${v.issuerName} · bill ${v.number}`, title: cut(v.title || "A bill for you", 70), lines: [formatAmount(BigInt(v.total), v.assetId), "Pay it from your pocket on Tsunagu."],
      stamp: v.state === "paid" ? "Paid" : undefined, footer: `tsunagu/${v.issuerHandle}`, tint: SAKURA };
  }
  if (kind === "receipt") {
    const slug = q.get("s") ?? "";
    if (!SLUG.test(slug)) return null;
    const [r] = await db.select({ r: receipts, status: paymentRequests.status, asset: paymentRequests.assetId, blockId: paymentRequests.blockId, purpose: paymentRequests.purpose, name: users.displayName })
      .from(receipts).innerJoin(paymentRequests, eq(receipts.paymentRequestId, paymentRequests.id)).leftJoin(users, eq(users.handle, receipts.payeeHandle)).where(eq(receipts.publicSlug, slug));
    if (!r) return null;
    const s = r.r.summary as { amount: string };
    const item = await itemBought({ id: r.r.paymentRequestId, purpose: r.purpose, blockId: r.blockId });
    return { kicker: "Tsunagu receipt", title: `${cut(r.name || r.r.payeeHandle, 40)} received ${formatAmount(BigInt(s.amount), assetOf(r.asset))}`, lines: [cut(item, 80)],
      stamp: r.status === "refunded" ? "Refunded" : "Paid", footer: `tsunagu/${r.r.payeeHandle}`, tint: MATCHA };
  }
  return null;
}

/**
 * The preview picture for a public page (ADR-197), built from the same rows the page reads. A link
 * that names nothing gets the site's own card, never an error image.
 */
export async function GET(request: Request) {
  const q = new URL(request.url).searchParams;
  const card = await cardFor(q).catch((e: unknown) => { log.error("og_card_failed", { error: String(e) }); return null; });
  const font = await zenMaru().catch((e: unknown) => { zen = null; log.error("og_font_missing", { error: String(e) }); return null; });
  if (!card || card === SITE) {
    const art = await loadSiteArt().catch((e: unknown) => { siteArt = null; log.error("og_art_missing", { error: String(e) }); return null; });
    return renderSite(font, art);
  }
  return render(card, font);
}
