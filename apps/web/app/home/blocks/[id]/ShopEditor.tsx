"use client";

import { SHOP_MAX_PER_ORDER, validateBlockTitle, validateShopConfig, type LocalPricing, type ShopConfig, ASSET_INFO } from "@tsunagu/core";
import { useState } from "react";
import type { AssetId } from "@tsunagu/core";
import { AssetChoice } from "../../../_ui/AssetChoice";
import { ICONS as EDIT } from "../../../_boards/C_EditTip";
import { ImagePicker } from "../../../_ui/ImagePicker";
import { ShareTools } from "../../../_ui/ShareTools";
import { Svg } from "../../../_ui/Svg";
import { EditorShell, useEditorExit } from "./EditorShell";
import { RemoveBlock, useBlockSave } from "./blockSave";
import { usePriceUnit } from "../../../_ui/PriceUnit";

interface DraftOption { id: string; kind: "meetup" | "courier"; label: string; fee: string }
type Props = {
  local?: LocalPricing | null;
  id: string; version: string; status: "draft" | "live" | "hidden"; title: string; config: { price: string; stock: number | null; description: string; maxPerOrder: number; photo: string | null; delivery: DraftOption[] };
  payUrl: string; embedUrl: string; /** Units bought or held right now, which count against the stock. */ taken: number;
  asset: AssetId; rusdAvailable: boolean; /** Why the asset can no longer change (the block has taken money), or null. */ assetLocked?: string | null;
};


/** Edit a shop item (design board C_EditShop). Once it is live, its link, QR code and embed appear. */
export function ShopEditor({ asset: initialAsset, rusdAvailable, assetLocked = null, id, version, status, title: initialTitle, config, payUrl, embedUrl, taken, local }: Props) {
  const [asset, setAsset] = useState<AssetId>(initialAsset);
  const pu = usePriceUnit(local, { noun: "Prices and fees", ckbExample: "12 or 2.5" }, asset);
  const ckb = (t: string): bigint | null => pu.parse(t);
  const exit = useEditorExit();
  const blockSave = useBlockSave(id, version);
  // A new item's stored placeholder name is not shown as if she had typed it.
  const [title, setTitle] = useState(initialTitle === "New item" ? "" : initialTitle);
  const [price, setPrice] = useState(() => pu.initialText(config.price, "price"));
  const [limited, setLimited] = useState(config.stock !== null);
  const [stock, setStock] = useState(String(config.stock ?? 10));
  // Worked out from what is typed, so it never disagrees with the stock beside it (QA area B).
  const typedStock = /^\d+$/.test(stock.trim()) ? Number(stock.trim()) : null;
  const stockLine = taken === 0 || typedStock === null ? "Sells out when this many are bought"
    : `${taken} sold or held, so ${Math.max(0, typedStock - taken)} left to sell`;
  const [maxPerOrder, setMaxPerOrder] = useState(String(config.maxPerOrder));
  const [description, setDescription] = useState(config.description);
  const [photo, setPhoto] = useState<string | null>(config.photo);
  const [options, setOptions] = useState<DraftOption[]>(config.delivery.map((d, i) => ({ ...d, fee: pu.initialText(d.fee, "delivery[].fee", i) })));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const delivery = options.map((o) => ({ ...o, label: o.label.trim(), fee: o.kind === "meetup" ? 0n : ckb(o.fee) }));
  const priceValue = ckb(price);
  // An empty or non-number "In stock" is a question, never 0: Number("") is 0 and would publish it sold out (QA area I F12).
  const stockMissing = limited && typedStock === null;
  const draft: ShopConfig | null = priceValue === null || delivery.some((d) => d.fee === null) || stockMissing ? null : {
    price: priceValue, stock: limited ? typedStock : null, description: description.trim(), maxPerOrder: Number(maxPerOrder), photo,
    delivery: delivery.map((d) => ({ id: d.id, kind: d.kind, label: d.label, fee: d.fee as bigint })),
  };
  const titleCheck = validateBlockTitle(title);
  const check = draft ? validateShopConfig(draft, ASSET_INFO[asset].symbol)
    : { ok: false as const, reason: stockMissing ? "How many are in stock? Type a whole number, or switch off Limited stock." : pu.problem };
  const problem = !titleCheck.ok ? titleCheck.reason : !check.ok ? check.reason : null;

  const setOption = (i: number, change: Partial<DraftOption>) => setOptions(options.map((o, j) => (j === i ? { ...o, ...change } : o)));
  const addOption = (kind: "meetup" | "courier") => setOptions([...options, { id: `${kind}-${Date.now().toString(36)}`.slice(0, 20), kind, label: kind === "meetup" ? "Meet-up" : "Courier", fee: kind === "meetup" ? "0" : "3" }]);

  async function handleSave(nextStatus: "live" | "hidden") {
    if (problem || !draft) { setError(problem); return; }
    setBusy(true); setError(null);
    const r = await blockSave.save({ title, asset, status: nextStatus, config: { ...draft, price: draft.price.toString(), delivery: draft.delivery.map((d) => ({ ...d, fee: d.fee.toString() })), local: pu.local({ price, "delivery[].fee": options.map((o) => (o.kind === "meetup" ? "0" : o.fee)) }) } });
    if (!r.ok) { setBusy(false); setError(r.error); return; }
    exit("saved");
  }

  return (
    <EditorShell art="/art/boardceditshop-1.svg" title="Shop item" jp="おみせ" backIcon={EDIT[0]} onPage={status === "live"}>
        <label className="form-field"><span>Item name</span><input value={title} maxLength={60} placeholder="e.g. Washi tape set: sakura" onChange={(e) => setTitle(e.target.value)} /></label>
        <label className="form-field"><span>What buyers get (optional)</span><textarea rows={2} maxLength={280} value={description} onChange={(e) => setDescription(e.target.value)} /></label>
        <ImagePicker label="Photo (optional)" hint="Shown on your page and to buyers. A clear photo of the item sells best." value={photo} onChange={setPhoto} testId="shop-photo" />
        {rusdAvailable && <AssetChoice asset={asset} onChange={setAsset} lockedReason={assetLocked} legend="Buyers pay in" />}
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
        {pu.select}
          <label className="form-field"><span>Price ({pu.label})</span><input inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} /></label>
          {pu.today(price) && <p className="hint">{pu.today(price)}</p>}
          <label className="form-field"><span>Most per order</span><input inputMode="numeric" value={maxPerOrder} onChange={(e) => setMaxPerOrder(e.target.value)} max={SHOP_MAX_PER_ORDER} /></label>
        </div>
        <div className="card toggles">
          <label><span><strong>Limited stock</strong><span className="sub">{limited ? stockLine : "No limit"}</span></span>
            <input type="checkbox" checked={limited} onChange={(e) => setLimited(e.target.checked)} /></label>
        </div>
        {limited && <label className="form-field"><span>In stock</span><input inputMode="numeric" value={stock} onChange={(e) => setStock(e.target.value)} /></label>}
        <fieldset className="form-field" style={{ gap: 8 }}>
          <legend>Delivery options</legend>
          {options.map((o, i) => (
            <div key={o.id} className="card" style={{ gap: 8 }} data-testid="delivery-option">
              <div className="kv"><strong>{o.kind === "meetup" ? "Meet-up · free" : "Courier"}</strong>
                {options.length > 1 && <button type="button" className="btn second plain small" onClick={() => setOptions(options.filter((_, j) => j !== i))}>Remove</button>}</div>
              <label className="form-field"><span>{o.kind === "meetup" ? "Where you meet" : "Where you send to"}</span><input value={o.label === "Meet-up" ? "" : o.label} maxLength={60} placeholder={o.kind === "meetup" ? "e.g. Meet-up in Shibuya" : "e.g. Courier anywhere in Japan"} onChange={(e) => setOption(i, { label: e.target.value || (o.kind === "meetup" ? "Meet-up" : "") })} /></label>
              {o.kind === "meetup" && o.label === "Meet-up" && <p className="hint" style={{ margin: 0 }} data-testid="meetup-no-place">Buyers will see only “Meet-up: you agree a time together”. Say where (a station, a shop, “anywhere in Osaka”) so they know before paying. Only ship? Add a courier, then remove this.</p>}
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
          <RemoveBlock id={id} title={title} disabled={busy} style={{ gridColumn: status === "live" ? undefined : "1 / -1" }} onRemoved={() => exit("removed")} onError={setError} />
        </div>
    </EditorShell>
  );
}
