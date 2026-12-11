"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, useTransition, type MouseEvent, type ReactNode, type RefObject } from "react";
import type { BuilderBlock } from "@/lib/page-blocks";
import { ICONS as DB } from "../_boards/S_DeskBuilder";
import { BLOCK_ICON } from "../_ui/kindIcons";
import { Svg } from "../_ui/Svg";
import { EditorPaneContext, type EditorPane } from "./blocks/[id]/EditorShell";
import { send } from "@/lib/send";

/** The builder takes over from the phone flow at the desktop breakpoint (globals.css, 1100 px). */
const DESK = "(min-width: 1100px)";
const subscribe = (onChange: () => void) => {
  const mq = window.matchMedia(DESK);
  mq.addEventListener("change", onChange);
  return () => mq.removeEventListener("change", onChange);
};

const TILE: Record<BuilderBlock["type"], string> = {
  group_order: "var(--sakura-light)", goal: "var(--fuji-light)", tip: "var(--yuzu-light)", unlock: "var(--fuji-light)", metered: "var(--matcha-light)",
  shop_item: "var(--matcha-light)", membership: "var(--yuzu-light)", ask: "var(--matcha-light)", api_access: "var(--drop)",
};
const SUBTITLE: Record<BuilderBlock["type"], string> = {
  group_order: "Charges only if enough people join", goal: "Charges only if the goal is reached", tip: "Fans send what they like, with a note",
  unlock: "Opens the moment it's paid", metered: "Paid chapter by chapter, stop any time", shop_item: "Sold with stock and delivery",
  membership: "Members approve each month", ask: "Paid only when you deliver in time", api_access: "Apps and AI agents pay per request",
};

function sealOf(b: BuilderBlock): { en: string; ja: string } {
  if (b.campaign) {
    const p = b.campaign.phase;
    return p === "open" ? { en: "Open", ja: "受付中" } : p === "full" ? { en: "Full", ja: "満員" } : p === "returning" ? { en: "Returning", ja: "返金中" } : { en: "Charging", ja: "精算中" };
  }
  if (b.appsOnly) return b.status === "live" ? { en: "On", ja: "稼働中" } : { en: "Off", ja: "停止" };
  return b.status === "live" ? { en: "Live", ja: "公開中" } : b.status === "hidden" ? { en: "Hidden", ja: "非表示" } : { en: "Draft", ja: "下書き" };
}

type SaveState = "saved" | "saving" | "error";

/**
 * What the editor's form holds right now: every field's value, every pressed choice and every
 * picture. Compared with what it held before the first touch, it tells whether there are changes
 * that aren't saved, whatever kind of block is open.
 */
function formSnapshot(root: HTMLElement): string {
  const parts: string[] = [];
  for (const el of root.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>("input, textarea, select")) {
    if (el instanceof HTMLInputElement && el.type === "file") parts.push(`f:${el.files?.length ?? 0}`);
    else if (el instanceof HTMLInputElement && (el.type === "checkbox" || el.type === "radio")) parts.push(`c:${el.checked}`);
    else parts.push(`v:${el.value}`);
  }
  for (const el of root.querySelectorAll("[aria-pressed], [aria-checked]")) parts.push(`p:${el.getAttribute("aria-pressed") ?? el.getAttribute("aria-checked")}`);
  for (const el of root.querySelectorAll("img")) parts.push(`i:${el.getAttribute("src")}`);
  return parts.join("\u0001");
}

const START_EVENTS = ["pointerdown", "keydown", "focusin"] as const;
const CHANGE_EVENTS = ["input", "change", "click"] as const;

/**
 * Whether the editor inside `box` has changes that aren't saved (QA area B: clicking another block
 * dropped them while the header said "Saved"). The starting point is taken at the first touch, so
 * a form that fills itself in as it loads doesn't count as a change.
 */
function useUnsavedChanges(box: RefObject<HTMLDivElement | null>, editorKey: string): [boolean, () => void] {
  const [dirty, setDirty] = useState(false);
  const baseline = useRef<string | null>(null);
  const [shownKey, setShownKey] = useState(editorKey);
  // A different block, or the same one after a save: nothing typed into it yet.
  if (shownKey !== editorKey) { setShownKey(editorKey); setDirty(false); }
  const forget = useCallback(() => { baseline.current = null; setDirty(false); }, []);
  useEffect(() => {
    baseline.current = null;
    const el = box.current;
    if (!el) return;
    let frame = 0;
    const start = () => { if (baseline.current === null) baseline.current = formSnapshot(el); };
    const check = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => { if (baseline.current !== null) setDirty(formSnapshot(el) !== baseline.current); });
    };
    for (const t of START_EVENTS) el.addEventListener(t, start, true);
    for (const t of CHANGE_EVENTS) el.addEventListener(t, check, true);
    // Pictures that finish uploading, rows added or removed: changes that come without an event.
    const mo = new MutationObserver(check);
    mo.observe(el, { subtree: true, childList: true, attributes: true, attributeFilter: ["src", "aria-pressed", "aria-checked"] });
    return () => {
      cancelAnimationFrame(frame); mo.disconnect();
      for (const t of START_EVENTS) el.removeEventListener(t, start, true);
      for (const t of CHANGE_EVENTS) el.removeEventListener(t, check, true);
    };
  }, [box, editorKey]);
  return [dirty, forget];
}

/** Where the creator asked to go while the open editor had changes that aren't saved. */
type Leaving = { kind: "block"; id: string } | { kind: "link"; href: string };

type Props = {
  handle: string;
  lookName: string;
  avatarSvg: string;
  blocks: BuilderBlock[];
  selectedId: string | null;
  /** The selected block's editor (or a running order's terms), rendered on the server. */
  editor: ReactNode;
  /** What she has earned so far, and the line under it: a figure in the header row. */
  earned: ReactNode;
  earnedNote: string;
  /** What needs her now (money to accept, orders to confirm, questions, orders to send), under the header. */
  needs?: ReactNode;
};

/**
 * The desktop page builder (board S_DeskBuilder): the creator's blocks in page order (drag or
 * arrow keys to reorder, show or hide, add), the selected block's editor, and the public page as
 * fans see it, live. Below the breakpoint it renders nothing and the phone flow stays.
 */
export function DeskBuilder(props: Props) {
  const isDesk = useSyncExternalStore(subscribe, () => window.matchMedia(DESK).matches, () => false);
  if (!isDesk) return null;
  return <Builder {...props} />;
}

function Builder({ handle, lookName, avatarSvg, blocks, selectedId, editor, earned, earnedNote, needs }: Props) {
  const router = useRouter();
  const [, startTransition] = useTransition();
  const [save, setSave] = useState<SaveState>("saved");
  const [error, setError] = useState<string | null>(null);
  const [previewVersion, setPreviewVersion] = useState(0);
  const [shared, setShared] = useState(false);
  const [copyFailed, setCopyFailed] = useState<string | null>(null);
  // Bumped with each save, in the same transition as the refresh, so the editor starts again from
  // what was stored (and its buttons are no longer busy) once the new figures arrive.
  const [editorVersion, setEditorVersion] = useState(0);
  const selected = blocks.find((b) => b.id === selectedId) ?? null;
  const editorBox = useRef<HTMLDivElement>(null);
  const [dirty, forgetChanges] = useUnsavedChanges(editorBox, `${selected?.id ?? ""}-${editorVersion}`);
  const [leaving, setLeaving] = useState<Leaving | null>(null);

  // Closing or reloading the tab with changes that aren't saved asks first, in the browser's words.
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const refresh = useCallback(() => {
    setPreviewVersion((v) => v + 1);
    startTransition(() => router.refresh());
  }, [router]);

  const pane = useMemo<EditorPane>(() => ({
    onDone(outcome) {
      setSave("saved"); setError(null);
      setPreviewVersion((v) => v + 1);
      startTransition(() => {
        setEditorVersion((v) => v + 1);
        if (outcome === "removed") router.replace("/home", { scroll: false });
        router.refresh();
      });
    },
  }), [router]);

  function go(to: Leaving) {
    setLeaving(null);
    if (to.kind === "block") startTransition(() => router.replace(`/home?block=${to.id}`, { scroll: false }));
    else router.push(to.href);
  }

  function select(id: string) {
    if (id === selectedId) return;
    if (dirty) { setLeaving({ kind: "block", id }); return; }
    go({ kind: "block", id });
  }

  /** A link inside the builder while changes aren't saved: ask before leaving them. */
  function guardLinks(e: MouseEvent) {
    if (!dirty || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const a = (e.target as Element).closest("a[href]");
    if (!a || a.getAttribute("target") === "_blank") return;
    e.preventDefault();
    setLeaving({ kind: "link", href: a.getAttribute("href") ?? "/home" });
  }

  function discardAndGo() {
    if (!leaving) return;
    forgetChanges();
    go(leaving);
  }

  async function handleShare() {
    const url = `${window.location.origin}/${handle}`;
    if (navigator.share) { await navigator.share({ title: `tsunagu/${handle}`, url }).catch(() => undefined); return; }
    // A refused clipboard shows the link to copy by hand, never nothing (creator audit P2-12).
    await navigator.clipboard.writeText(url).then(() => { setShared(true); setCopyFailed(null); setTimeout(() => setShared(false), 2000); }, () => setCopyFailed(url));
  }

  return (
    <div className="desk-builder" data-testid="desk-builder" onClickCapture={guardLinks}>
      <header className="db-head">
        <h1 className="display">My page</h1>
        <Link href={`/${handle}`} className="db-handle"><Svg svg={avatarSvg} />tsunagu/{handle}</Link>
        <span className={`db-saved ${save === "saved" && dirty ? "unsaved" : save}`} role="status" data-testid="builder-saved">
          {save === "saving" ? "Saving…" : save === "error" ? "Not saved" : dirty ? "Changes not saved yet" : <><Svg svg={DB[6]} />Saved</>}
        </span>
        <span className="db-earned" title={earnedNote} data-testid="builder-earned"><span className="sub">Earned so far</span><strong className="display">{earned}</strong></span>
        <span className="db-head-actions">
          <Link href="/look?from=home" className="btn second plain db-btn press"><Svg svg={DB[7]} />Look: {lookName}</Link>
          <Link href={`/${handle}`} className="btn second plain db-btn press"><Svg svg={DB[8]} />See my page</Link>
          <button type="button" className="btn db-btn db-share press" onClick={handleShare}><Svg svg={DB[9]} />{shared ? "Link copied" : "Share my link"}</button>
        </span>
      </header>
      {copyFailed && (
        <div className="alert db-error" role="status" data-testid="builder-copy-failed">
          This browser didn&apos;t let Tsunagu copy. Your link: <input readOnly value={copyFailed} aria-label="Your page's link" onFocus={(e) => e.currentTarget.select()} style={{ width: 280 }} />
          <button type="button" className="btn second plain small" onClick={() => setCopyFailed(null)}>Done</button>
        </div>
      )}
      {needs && <div className="db-needs" data-testid="builder-needs">{needs}</div>}
      {error && !leaving && <div className="alert db-error" role="alert">{error}</div>}
      {leaving && selected && (
        <div className="alert db-error db-leave" role="alertdialog" aria-labelledby="db-leave-text" data-testid="builder-unsaved">
          <span id="db-leave-text">Your changes to “{selected.title}” aren&apos;t saved yet. Save them first, or leave them?</span>
          <span className="db-leave-actions">
            <button type="button" className="btn second plain small" onClick={() => setLeaving(null)} autoFocus>Keep editing</button>
            <button type="button" className="btn second plain small danger" onClick={discardAndGo}>Leave without saving</button>
          </span>
        </div>
      )}
      <BlockColumn blocks={blocks} selectedId={selectedId} onSelect={select}
        onSaving={() => { setSave("saving"); setError(null); }}
        onSaved={() => { setSave("saved"); refresh(); }}
        onFailed={(message, answered) => {
          setSave("error"); setError(message);
          // Show what is stored now, but only when Tsunagu answered: offline, a refresh would leave
          // the builder for the browser's no-connection page (QA area B).
          if (answered) startTransition(() => router.refresh());
        }} />
      <section className="db-pane db-editor" aria-labelledby="db-edit-title" data-testid="builder-editor">
        {selected ? (
          <>
            <div className="db-editor-head">
              <span className="db-tile big" style={{ background: TILE[selected.type] }}><Svg svg={BLOCK_ICON[selected.type]} /></span>
              <div className="grow"><h2 id="db-edit-title" className="display">{selected.kindLabel}</h2><span className="sub">{SUBTITLE[selected.type]}</span></div>
              <Seal block={selected} big />
            </div>
            <EditorPaneContext.Provider value={pane}>
              <div key={`${selected.id}-${editorVersion}`} ref={editorBox} className="db-editor-body">{editor}</div>
            </EditorPaneContext.Provider>
            <p className="hint">Saved changes show on your page right away.</p>
          </>
        ) : <p className="sub" id="db-edit-title">Choose a block to edit it.</p>}
      </section>
      <Preview handle={handle} version={previewVersion} selected={selected} onSelect={select} />
    </div>
  );
}

function Seal({ block, big }: { block: BuilderBlock; big?: boolean }) {
  const s = sealOf(block);
  return <span className={`db-seal${big ? " big" : ""}${s.en.length > 5 ? " long" : ""}`}><span className="display">{s.en}</span>{big && <span lang="ja">{s.ja}</span>}</span>;
}

type ColumnProps = {
  blocks: BuilderBlock[];
  selectedId: string | null;
  onSelect(id: string): void;
  onSaving(): void;
  onSaved(): void;
  /** `answered`: Tsunagu replied (a refusal), as opposed to not being reached at all. */
  onFailed(message: string, answered: boolean): void;
};

/** The left pane: the blocks in page order. Drag a handle, or focus it and press the arrow keys. */
function BlockColumn({ blocks, selectedId, onSelect, onSaving, onSaved, onFailed }: ColumnProps) {
  const [rows, setRows] = useState(blocks);
  // What the server last sent: the order to fall back to if a change doesn't save.
  const [stored, setStored] = useState(blocks);
  if (stored !== blocks) { setStored(blocks); setRows(blocks); }
  const [dragging, setDragging] = useState<string | null>(null);
  const [announce, setAnnounce] = useState("");
  const handles = useRef(new Map<string, HTMLButtonElement>());
  const dragFrom = useRef("");

  async function commit(next: BuilderBlock[], moved?: BuilderBlock) {
    onSaving();
    const r = await send("/api/blocks/reorder", { json: { ids: next.map((b) => b.id), scope: "page" }, fallback: "The new order didn't save. Try again." });
    if (!r.ok) {
      setRows(stored);
      onFailed(r.status === null ? "The new order didn't save: Tsunagu couldn't be reached. Your blocks are back in their saved order; check your connection and try again." : r.error, r.status !== null);
      return;
    }
    if (moved) setAnnounce(`${moved.title} is now number ${next.findIndex((b) => b.id === moved.id) + 1} of ${next.length} on your page.`);
    onSaved();
  }

  function move(id: string, by: number) {
    const i = rows.findIndex((b) => b.id === id);
    const j = i + by;
    if (i < 0 || j < 0 || j >= rows.length) return;
    const next = [...rows];
    const [m] = next.splice(i, 1);
    if (!m) return;
    next.splice(j, 0, m);
    setRows(next);
    void commit(next, m);
    requestAnimationFrame(() => handles.current.get(id)?.focus());
  }

  function dragOver(overId: string) {
    if (!dragging || dragging === overId) return;
    const from = rows.findIndex((b) => b.id === dragging);
    const to = rows.findIndex((b) => b.id === overId);
    if (from < 0 || to < 0) return;
    const next = [...rows];
    const [m] = next.splice(from, 1);
    if (!m) return;
    next.splice(to, 0, m);
    setRows(next);
  }

  function dragEnd() {
    const moved = rows.find((b) => b.id === dragging);
    setDragging(null);
    if (rows.map((b) => b.id).join() !== dragFrom.current) void commit(rows, moved);
  }

  async function toggle(b: BuilderBlock) {
    const status = b.status === "live" ? "hidden" : "live";
    onSaving();
    const r = await send(`/api/blocks/${b.id}`, { method: "PATCH", json: { status }, fallback: "That didn't save. Try again." });
    if (!r.ok) {
      onFailed(r.status === null ? `“${b.title}” wasn't ${status === "live" ? "shown" : "hidden"}: Tsunagu couldn't be reached. Check your connection and try again.` : `${b.title}: ${r.error}`, r.status !== null);
      return;
    }
    setRows((rs) => rs.map((x) => (x.id === b.id ? { ...x, status } : x)));
    setAnnounce(`${b.title} is ${status === "live" ? (b.appsOnly ? "on" : "on your page") : b.appsOnly ? "off" : "hidden from your page"}.`);
    onSaved();
  }

  return (
    <section className="db-pane db-blocks" aria-labelledby="db-blocks-title">
      <div className="db-blocks-head"><h2 id="db-blocks-title" className="display">Your blocks</h2><span className="sub" id="db-reorder-hint">Drag, or use the arrow keys, to reorder</span></div>
      <ol className="db-list" data-testid="builder-list">
        {rows.map((b, i) => {
          const active = b.id === selectedId;
          const canToggle = !b.campaign;
          const visible = b.status === "live";
          return (
            <li key={b.id} className={`db-row${active ? " active" : ""}${dragging === b.id ? " dragging" : ""}${visible || b.campaign ? "" : " off"}`} data-testid="builder-block"
              onDragOver={(e) => { e.preventDefault(); dragOver(b.id); }} onDrop={(e) => e.preventDefault()}>
              <button type="button" className="db-drag" draggable aria-describedby="db-reorder-hint"
                ref={(el) => { if (el) handles.current.set(b.id, el); else handles.current.delete(b.id); }}
                aria-label={`Move ${b.title}, number ${i + 1} of ${rows.length}`}
                onDragStart={(e) => {
                  e.dataTransfer.effectAllowed = "move";
                  e.dataTransfer.setData("text/plain", b.id);
                  const row = e.currentTarget.closest("li");
                  if (row) e.dataTransfer.setDragImage(row, 24, 24);
                  dragFrom.current = rows.map((x) => x.id).join();
                  setDragging(b.id);
                }}
                onDragEnd={dragEnd}
                onKeyDown={(e) => {
                  if (e.key === "ArrowUp") { e.preventDefault(); move(b.id, -1); }
                  if (e.key === "ArrowDown") { e.preventDefault(); move(b.id, 1); }
                }}><Svg svg={DB[10]} /></button>
              <span className="db-tile" style={{ background: TILE[b.type] }}><Svg svg={BLOCK_ICON[b.type]} /></span>
              <button type="button" className="db-name" onClick={() => onSelect(b.id)} aria-current={active ? "true" : undefined}>
                <strong>{b.title}</strong><span className="sub">{b.kindLabel} · {b.detail}{b.appsOnly ? " · for apps, not on your page" : ""}</span>
              </button>
              <Seal block={b} />
              {canToggle && (
                <button type="button" className="db-icon-btn press" onClick={() => toggle(b)} data-testid="builder-toggle"
                  aria-label={visible ? (b.appsOnly ? `Turn off ${b.title}` : `Hide ${b.title} from your page`) : (b.appsOnly ? `Turn on ${b.title}` : `Show ${b.title} on your page`)}
                  title={visible ? (b.appsOnly ? "Turn off" : "Hide from page") : (b.appsOnly ? "Turn on" : "Show on page")}>
                  <EyeIcon open={visible} />
                </button>
              )}
              <button type="button" className={`db-icon-btn db-edit press${active ? " on" : ""}`} aria-pressed={active} aria-label={`Edit ${b.title}`} onClick={() => onSelect(b.id)}>
                <Svg svg={DB[15]} />
              </button>
            </li>
          );
        })}
      </ol>
      <span className="sr-only" role="status" aria-live="polite">{announce}</span>
      <Link href="/home/add" className="add-block db-add press"><Svg svg={DB[25]} />Add a block</Link>
    </section>
  );
}

function EyeIcon({ open }: { open: boolean }) {
  return (
    <svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="#2E2430" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round">
      <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" />
      <circle cx="12" cy="12" r="3" />
      {!open && <path d="M4 20L20 4" />}
    </svg>
  );
}

/** The width the public page is laid out at inside the preview: a phone. */
const PHONE_W = 390;
const PHONE_H = 844;

/**
 * The right pane: the creator's real public page, framed at phone width and scaled to fit. The
 * selected block is outlined and scrolled into view; clicking a block in it selects that block.
 * Links inside never navigate: it is a preview.
 */
function Preview({ handle, version, selected, onSelect }: { handle: string; version: number; selected: BuilderBlock | null; onSelect(id: string): void }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0.8);
  const [loaded, setLoaded] = useState(false);
  const selectRef = useRef(onSelect);
  useEffect(() => { selectRef.current = onSelect; }, [onSelect]);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => { if (entry) setScale(Math.min(0.86, entry.contentRect.width / PHONE_W)); });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const highlight = useCallback(() => {
    const doc = frame.current?.contentDocument;
    if (!doc) return;
    for (const el of doc.querySelectorAll<HTMLElement>("[data-builder-selected]")) {
      el.removeAttribute("data-builder-selected");
      el.style.outline = ""; el.style.outlineOffset = "";
    }
    if (!selected) return;
    const el = doc.querySelector<HTMLElement>(`[data-block-id="${CSS.escape(selected.id)}"]`);
    if (!el) return;
    el.setAttribute("data-builder-selected", "");
    el.style.outline = "3px dashed #D9434E";
    el.style.outlineOffset = "5px";
    el.scrollIntoView({ block: "center" });
  }, [selected]);

  useEffect(() => { if (loaded) highlight(); }, [loaded, highlight]);

  function handleLoad() {
    const doc = frame.current?.contentDocument;
    if (doc) {
      // A preview: nothing inside navigates or pays; a click on a block selects it here.
      doc.addEventListener("click", (e) => {
        e.preventDefault();
        const hit = (e.target as Element | null)?.closest?.("[data-block-id]");
        const id = hit?.getAttribute("data-block-id");
        if (id) selectRef.current(id);
      }, true);
      doc.addEventListener("submit", (e) => e.preventDefault(), true);
      // Its links and buttons lead nowhere here, so the keyboard skips them; a screen reader can still read the page.
      for (const el of doc.querySelectorAll<HTMLElement>("a[href], button, input, select, textarea, [tabindex]")) el.tabIndex = -1;
    }
    setLoaded(true);
    highlight();
  }

  const note = selected && !selected.campaign && selected.status !== "live"
    ? selected.appsOnly ? "This block is off. Apps can't pay for it until you turn it on." : `“${selected.title}” is ${selected.status === "draft" ? "a draft" : "hidden"}, so fans don't see it.`
    : selected?.appsOnly ? "Access for apps isn't on your page: apps call it at its own address." : null;

  return (
    <section className="db-preview" aria-labelledby="db-preview-title">
      <h2 id="db-preview-title" className="db-preview-title"><span className="db-live-dot" aria-hidden="true" />Live preview · what fans see</h2>
      <div ref={box} className="db-phone" style={{ height: PHONE_H * scale + 28 }}>
        <div className="db-screen" style={{ width: PHONE_W * scale, height: PHONE_H * scale }}>
          <iframe key={version} ref={frame} src={`/${handle}?preview=1`} title={`Preview of tsunagu/${handle}`}
            onLoad={handleLoad} style={{ width: PHONE_W, height: PHONE_H, transform: `scale(${scale})` }} data-testid="builder-preview" />
        </div>
      </div>
      {note && <p className="db-preview-note" data-testid="builder-preview-note">{note}</p>}
      <Link href={`/${handle}`} className="see-all">Open my page in full</Link>
    </section>
  );
}
