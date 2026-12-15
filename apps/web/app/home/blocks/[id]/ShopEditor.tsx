"use client";

import { SHOP_MAX_PER_ORDER, SHOP_MAX_VARIANTS, SHOP_VARIANT_LABEL_MAX, validateBlockTitle, validateShopConfig, type LocalPricing, type ShopConfig, ASSET_INFO } from "@tsunagu/core";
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
import Link from "next/link";

interface DraftOption { id: string; kind: "meetup" | "courier"; label: string; fee: string }
interface DraftVariant { id: string; label: string; price: string; stock: string }
type Props = {
  local?: LocalPricing | null;
  id: string; version: string; status: "draft" | "live" | "hidden"; title: string; config: { price: string; stock: number | null; description: string; maxPerOrder: number; photo: string | null; delivery: DraftOption[]; variants: Array<{ id: string; label: string; price: string; stock: number | null }> };
  payUrl: string; embedUrl: string; /** Units bought or held right now, which count against the stock. */ taken: number;
  /** Units of each choice bought or held right now. */ takenByVariant?: Record<string, number>;
  asset: AssetId; rusdAvailable: boolean; /** Why the asset can no longer change (the block has taken money), or null. */ assetLocked?: string | null;
};


/** Edit a shop item (design board C_EditShop). Once it is live, its link, QR code and embed appear. */
export function ShopEditor({ asset: initialAsset, rusdAvailable, assetLocked = null, id, version, status, title: initialTitle, config, payUrl, embedUrl, taken, takenByVariant = {}, local }: Props) {
  const [asset, setAsset] = useState<AssetId>(initialAsset);
  const pu = usePriceUnit(local, { noun: "Prices and fees", ckbExample: "12 or 2.5", payer: "Buyers" }, asset);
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
  // Choices (ADR-220): each its own price and stock; an empty stock means no limit.
  const [variants, setVariants] = useState<DraftVariant[]>(config.variants.map((v, i) => ({ id: v.id, label: v.label, price: pu.initialText(v.price, "variants[].price", i), stock: v.stock === null ? "" : String(v.stock) })));
  const setVariant = (i: number, change: Partial<DraftVariant>) => setVariants(variants.map((v, j) => (j === i ? { ...v, ...change } : v)));
  const addVariant = () => setVariants([...variants, ...(variants.length === 0 ? [0, 1] : [0]).map((k) => ({ id: `v-${(Date.now() + k).toString(36)}`.slice(0, 20), label: "", price: variants.at(-1)?.price ?? price, stock: limited ? stock : "" }))]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const delivery = options.map((o) => ({ ...o, label: o.label.trim(), fee: o.kind === "meetup" ? 0n : ckb(o.fee) }));
  // With choices, the item's own price is its first choice's, so pages that read the item price agree.
  const itemPriceText = variants[0]?.price ?? price;
  const priceValue = ckb(itemPriceText);
  // An empty or non-number "In stock" is a question, never 0: Number("") is 0 and would publish it sold out (QA area I F12).
  const hasVariants = variants.length > 0;
  const stockMissing = !hasVariants && limited && typedStock === null;
  const variantValues = variants.map((v) => ({ id: v.id, label: v.label.trim(), price: ckb(v.price), stock: v.stock.trim() === "" ? null : /^\d+$/.test(v.stock.trim()) ? Number(v.stock.trim()) : NaN }));
  const variantBad = variantValues.some((v) => v.price === null || Number.isNaN(v.stock));
  const draft: ShopConfig | null = priceValue === null || delivery.some((d) => d.fee === null) || stockMissing || variantBad ? null : {
    price: priceValue, stock: hasVariants ? null : limited ? typedStock : null, description: description.trim(), maxPerOrder: Number(maxPerOrder), photo,
    delivery: delivery.map((d) => ({ id: d.id, kind: d.kind, label: d.label, fee: d.fee as bigint })),
    variants: variantValues.map((v) => ({ id: v.id, label: v.label, price: v.price as bigint, stock: v.stock })),
  };
  const titleCheck = validateBlockTitle(title);
  const check = draft ? validateShopConfig(draft, ASSET_INFO[asset].symbol)
    : { ok: false as const, reason: stockMissing ? "How many are in stock? Type a whole number, or switch off Limited stock."
      : variantBad ? "Give each choice a price, and a stock as a whole number (or leave stock empty for no limit)." : pu.problem };
  const problem = !titleCheck.ok ? titleCheck.reason : !check.ok ? check.reason : null;

  const setOption = (i: number, change: Partial<DraftOption>) => setOptions(options.map((o, j) => (j === i ? { ...o, ...change } : o)));
  const addOption = (kind: "meetup" | "courier") => setOptions([...options, { id: `${kind}-${Date.now().toString(36)}`.slice(0, 20), kind, label: kind === "meetup" ? "Meet-up" : "Courier", fee: kind === "meetup" ? "0" : "3" }]);

  async function handleSave(nextStatus: "live" | "hidden") {
    if (problem || !draft) { setError(problem); return; }
    setBusy(true); setError(null);
    const r = await blockSave.save({ title, asset, status: nextStatus, config: { ...draft, price: draft.price.toString(), delivery: draft.delivery.map((d) => ({ ...d, fee: d.fee.toString() })),
      variants: draft.variants.map((v) => ({ ...v, price: v.price.toString() })),
      local: pu.local({ price: itemPriceText, "delivery[].fee": options.map((o) => (o.kind === "meetup" ? "0" : o.fee)), ...(hasVariants ? { "variants[].price": variants.map((v) => v.price) } : {}) }) } });
    if (!r.ok) { setBusy(false); setError(r.error); return; }
    exit("saved");
  }

  return (
    <EditorShell art="/art/boardceditshop-1.svg" title="Shop item" jp="おみせ" backIcon={EDIT[0]} onPage={status === "live"}>
        <label className="form-field"><span>Item name</span><input value={title} maxLength={60} placeholder="e.g. Washi tape set: sakura" onChange={(e) => setTitle(e.target.value)} /></label>
        <label className="form-field"><span>What buyers get (optional)</span><textarea rows={2} maxLength={280} value={description} onChange={(e) => setDescription(e.target.value)} /></label>
        <ImagePicker label="Photo (optional)" hint="Shown on your page and to buyers. A clear photo of the item sells best." value={photo} onChange={setPhoto} testId="shop-photo" />
        {rusdAvailable && <AssetChoice asset={asset} onChange={setAsset} lockedReason={assetLocked} legend="Buyers pay in" />}
        <div style={{ display: "grid", gridTemplateColumns: hasVariants ? "1fr" : "1fr 1fr", gap: 10, alignItems: "end" }}>
          {!hasVariants && <label className="form-field"><span>Price ({pu.label})</span><input inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} /></label>}
          <label className="form-field"><span>Most per order</span><input inputMode="numeric" value={maxPerOrder} onChange={(e) => setMaxPerOrder(e.target.value)} max={SHOP_MAX_PER_ORDER} /></label>
        </div>
        {!hasVariants && pu.today(price) && <p className="hint">{pu.today(price)}</p>}
        {pu.select}
        {hasVariants && <p className="hint" style={{ margin: 0 }}>Each choice has its own price, below.</p>}
        <fieldset className="form-field" style={{ gap: 8 }} data-testid="shop-variants">
          <legend>Choices (optional)</legend>
          <p className="hint" style={{ margin: 0 }}>Sizes, colours or versions. Each has its own price and stock, and buyers pick one.</p>
          {variants.map((v, i) => {
            const sold = takenByVariant[v.id] ?? 0;
            const typed = /^\d+$/.test(v.stock.trim()) ? Number(v.stock.trim()) : null;
            return (
              <div key={v.id} className="card" style={{ gap: 8 }} data-testid="shop-variant">
                <div className="kv"><strong>Choice {i + 1}</strong>
                  <button type="button" className="btn second plain small" onClick={() => setVariants(variants.filter((_, j) => j !== i))}>Remove</button></div>
                <label className="form-field"><span>Name</span><input value={v.label} maxLength={SHOP_VARIANT_LABEL_MAX} placeholder={i === 0 ? "e.g. M" : "e.g. L"} onChange={(e) => setVariant(i, { label: e.target.value })} data-testid="variant-label" /></label>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                  <label className="form-field"><span>Price ({pu.label})</span><input inputMode="decimal" value={v.price} onChange={(e) => setVariant(i, { price: e.target.value })} data-testid="variant-price" /></label>
                  <label className="form-field"><span>In stock</span><input inputMode="numeric" value={v.stock} placeholder="No limit" onChange={(e) => setVariant(i, { stock: e.target.value })} data-testid="variant-stock" /></label>
                </div>
                {sold > 0 && <p className="hint" style={{ margin: 0 }}>{sold} sold or held{typed !== null ? `, so ${Math.max(0, typed - sold)} left to sell` : ""}</p>}
              </div>
            );
          })}
          {variants.length < SHOP_MAX_VARIANTS && <button type="button" className="btn second plain small" onClick={addVariant} data-testid="add-variant">{hasVariants ? "Add a choice" : "Add choices"}</button>}
          {variants.length === 1 && <p className="hint" style={{ margin: 0 }}>Add a second choice, or remove this one.</p>}
        </fieldset>
        {!hasVariants && (
          <>
            <div className="card toggles">
              <label><span><strong>Limited stock</strong><span className="sub">{limited ? stockLine : "No limit"}</span></span>
                <input type="checkbox" checked={limited} onChange={(e) => setLimited(e.target.checked)} /></label>
            </div>
            {limited && <label className="form-field"><span>In stock</span><input inputMode="numeric" value={stock} onChange={(e) => setStock(e.target.value)} /></label>}
          </>
        )}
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
        <p className="hint">Paid orders show up in Orders to send, with the buyer&apos;s choice, delivery and note. <Link href="/home/discounts">Discount codes</Link> work on every shop item, or on one you pick.</p>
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
