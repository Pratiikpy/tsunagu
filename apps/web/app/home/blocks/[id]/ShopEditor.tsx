"use client";

import { SHOP_MAX_PER_ORDER, validateBlockTitle, validateShopConfig, type LocalPricing, type ShopConfig, ASSET_INFO } from "@tsunagu/core";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { formatAmount, type AssetId } from "@tsunagu/core";
import { AssetChoice } from "../../../_ui/AssetChoice";
import { ICONS as EDIT } from "../../../_boards/C_EditTip";
import { ImagePicker } from "../../../_ui/ImagePicker";
import { ShareTools } from "../../../_ui/ShareTools";
import { Svg } from "../../../_ui/Svg";
import { usePriceUnit } from "../../../_ui/PriceUnit";

interface DraftOption { id: string; kind: "meetup" | "courier"; label: string; fee: string }
type Props = {
  local?: LocalPricing | null;
  id: string; status: "draft" | "live" | "hidden"; title: string; config: { price: string; stock: number | null; description: string; maxPerOrder: number; photo: string | null; delivery: DraftOption[] };
  payUrl: string; embedUrl: string; left: number | null;
  asset: AssetId; rusdAvailable: boolean;
};


/** Edit a shop item (design board C_EditShop). Once it is live, its link, QR code and embed appear. */
export function ShopEditor({ asset: initialAsset, rusdAvailable, id, status, title: initialTitle, config, payUrl, embedUrl, left, local }: Props) {
  const [asset, setAsset] = useState<AssetId>(initialAsset);
  const fmt = (v: bigint) => formatAmount(v, asset);
  const pu = usePriceUnit(local, { noun: "Prices and fees", ckbExample: "12 or 2.5" }, asset);
  const ckb = (t: string): bigint | null => pu.parse(t);
  const router = useRouter();
  const [title, setTitle] = useState(initialTitle);
  const [price, setPrice] = useState(() => pu.initialText(config.price, "price"));
  const [limited, setLimited] = useState(config.stock !== null);
  const [stock, setStock] = useState(String(config.stock ?? 10));
  const [maxPerOrder, setMaxPerOrder] = useState(String(config.maxPerOrder));
  const [description, setDescription] = useState(config.description);
  const [photo, setPhoto] = useState<string | null>(config.photo);
  const [options, setOptions] = useState<DraftOption[]>(config.delivery.map((d, i) => ({ ...d, fee: pu.initialText(d.fee, "delivery[].fee", i) })));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const delivery = options.map((o) => ({ ...o, label: o.label.trim(), fee: o.kind === "meetup" ? 0n : ckb(o.fee) }));
  const priceValue = ckb(price);
  const draft: ShopConfig | null = priceValue === null || delivery.some((d) => d.fee === null) ? null : {
    price: priceValue, stock: limited ? Number(stock) : null, description: description.trim(), maxPerOrder: Number(maxPerOrder), photo,
    delivery: delivery.map((d) => ({ id: d.id, kind: d.kind, label: d.label, fee: d.fee as bigint })),
  };
  const titleCheck = validateBlockTitle(title);
  const check = draft ? validateShopConfig(draft, ASSET_INFO[asset].symbol) : { ok: false as const, reason: pu.problem };
  const problem = !titleCheck.ok ? titleCheck.reason : !check.ok ? check.reason : null;

  const setOption = (i: number, change: Partial<DraftOption>) => setOptions(options.map((o, j) => (j === i ? { ...o, ...change } : o)));
  const addOption = (kind: "meetup" | "courier") => setOptions([...options, { id: `${kind}-${Date.now().toString(36)}`.slice(0, 20), kind, label: kind === "meetup" ? "Meet-up" : "Courier", fee: kind === "meetup" ? "0" : "3" }]);

  async function handleSave(nextStatus: "live" | "hidden") {
    if (problem || !draft) { setError(problem); return; }
    setBusy(true); setError(null);
    const r = await fetch(`/api/blocks/${id}`, {
      method: "PATCH", headers: { "content-type": "application/json" },
      body: JSON.stringify({ title, asset, status: nextStatus, config: { ...draft, price: draft.price.toString(), delivery: draft.delivery.map((d) => ({ ...d, fee: d.fee.toString() })), local: pu.local({ price, "delivery[].fee": options.map((o) => (o.kind === "meetup" ? "0" : o.fee)) }) } }),
    }).catch(() => null);
    const j = (await r?.json().catch(() => ({}))) as { error?: string };
    if (!r?.ok) { setBusy(false); setError(j.error ?? "That didn't save. Try again."); return; }
    router.push("/home");
    router.refresh();
  }
  async function handleRemove() {
    setBusy(true);
    const r = await fetch(`/api/blocks/${id}`, { method: "DELETE" }).catch(() => null);
    if (!r?.ok) { setBusy(false); setError("That didn't work. Try again."); return; }
    router.push("/home");
    router.refresh();
  }

  return (
    <div className="phone">
      <header className="edit-scene">
        <img src="/art/boardcedittip-1.svg" alt="" />
        <Link href="/home" aria-label="Back" className="round-btn press top-left"><Svg svg={EDIT[0]} /></Link>
        <div className="edit-title"><h1 className="display">Shop item</h1><span lang="ja">おみせ</span></div>
      </header>
      <main className="pocket-body" style={{ borderTop: 0, gap: 14 }}>
        <label className="form-field"><span>Item name</span><input value={title} maxLength={60} onChange={(e) => setTitle(e.target.value)} /></label>
        <label className="form-field"><span>What buyers get (optional)</span><textarea rows={2} maxLength={280} value={description} onChange={(e) => setDescription(e.target.value)} /></label>
        <ImagePicker label="Photo (optional)" hint="Shown on your page and to buyers. A clear photo of the item sells best." value={photo} onChange={setPhoto} testId="shop-photo" />
        {rusdAvailable && <AssetChoice asset={asset} onChange={setAsset} legend="Buyers pay in" />}
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
        {pu.select}
          <label className="form-field"><span>Price ({pu.label})</span><input inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} /></label>
          {pu.today(price) && <p className="hint">{pu.today(price)}</p>}
          <label className="form-field"><span>Most per order</span><input inputMode="numeric" value={maxPerOrder} onChange={(e) => setMaxPerOrder(e.target.value)} max={SHOP_MAX_PER_ORDER} /></label>
        </div>
        <div className="card toggles">
          <label><span><strong>Limited stock</strong><span className="sub">{limited ? (left === null ? "Sells out when this many are bought" : `${left} left to sell right now`) : "No limit"}</span></span>
            <input type="checkbox" checked={limited} onChange={(e) => setLimited(e.target.checked)} /></label>
        </div>
        {limited && <label className="form-field"><span>In stock</span><input inputMode="numeric" value={stock} onChange={(e) => setStock(e.target.value)} /></label>}
        <fieldset className="form-field" style={{ gap: 8 }}>
          <legend>Delivery options</legend>
          {options.map((o, i) => (
            <div key={o.id} className="card" style={{ gap: 8 }} data-testid="delivery-option">
              <div className="kv"><strong>{o.kind === "meetup" ? "Meet-up · free" : "Courier"}</strong>
                {options.length > 1 && <button type="button" className="btn second plain small" onClick={() => setOptions(options.filter((_, j) => j !== i))}>Remove</button>}</div>
              <label className="form-field"><span>{o.kind === "meetup" ? "Where" : "Where you send to"}</span><input value={o.label} maxLength={60} onChange={(e) => setOption(i, { label: e.target.value })} /></label>
              {o.kind === "courier" && <label className="form-field"><span>Delivery fee ({pu.label})</span><input inputMode="decimal" value={o.fee} onChange={(e) => setOption(i, { fee: e.target.value })} /></label>}
            </div>
          ))}
          {options.length < 4 && (
            <div style={{ display: "flex", gap: 8 }}>
              <button type="button" className="btn second plain small" onClick={() => addOption("meetup")}>Add meet-up</button>
              <button type="button" className="btn second plain small" onClick={() => addOption("courier")}>Add courier</button>
            </div>
          )}
        </fieldset>
        <p className="hint">Paid orders show up in Orders to send, with the buyer&apos;s delivery choice and note.</p>
        {status === "live" && <ShareTools url={payUrl} embedUrl={embedUrl} title={title} />}
        {(error ?? problem) && <div className="alert" role="alert">{error ?? problem}</div>}
        <button type="button" className="btn" disabled={busy || Boolean(problem)} onClick={() => handleSave("live")}>
          {status === "live" ? "Save item" : "Save and put it on my page"}<Svg svg={EDIT[2]} />
        </button>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
          {status === "live" && <button type="button" className="btn second plain" disabled={busy} onClick={() => handleSave("hidden")}>Hide from page</button>}
          <button type="button" className="btn second plain" disabled={busy} onClick={handleRemove} style={{ gridColumn: status === "live" ? undefined : "1 / -1" }}>Remove</button>
        </div>
      </main>
    </div>
  );
}
