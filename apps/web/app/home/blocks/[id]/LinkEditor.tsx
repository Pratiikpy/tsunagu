"use client";

import { LINK_ICONS, linkHost, safeLinkUrl, validateBlockTitle, type LinkIcon } from "@tsunagu/core";
import { useState } from "react";
import { ICONS as EDIT } from "../../../_boards/C_EditTip";
import { LINK_ICON, LINK_ICON_NAME } from "../../../_ui/linkIcons";
import { Svg } from "../../../_ui/Svg";
import { EditorShell, useEditorExit } from "./EditorShell";
import { RemoveBlock, useBlockSave } from "./blockSave";
import "./link-editor.css";

type Props = { id: string; version: string; status: "draft" | "live" | "hidden"; title: string; url: string; icon: LinkIcon | null };

/** A plain link on the page (ADR-222): a title, a web address and an optional icon. It takes no payment. */
export function LinkEditor({ id, version, status, title: initialTitle, url: initialUrl, icon: initialIcon }: Props) {
  const exit = useEditorExit();
  const blockSave = useBlockSave(id, version);
  // A new link's stored placeholder name is not shown as if she had typed it.
  const [title, setTitle] = useState(initialTitle === "My link" && !initialUrl ? "" : initialTitle);
  const [url, setUrl] = useState(initialUrl);
  const [icon, setIcon] = useState<LinkIcon | null>(initialIcon);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const safe = safeLinkUrl(url);
  const titleCheck = validateBlockTitle(title);
  const problem = !titleCheck.ok ? titleCheck.reason : "refusal" in safe ? safe.refusal : null;

  async function handleSave(nextStatus: "live" | "hidden") {
    if (problem || "refusal" in safe) { setError(problem); return; }
    setBusy(true); setError(null);
    const r = await blockSave.save({ title, status: nextStatus, config: { url: safe.url, icon } });
    if (!r.ok) { setBusy(false); setError(r.error); return; }
    exit("saved");
  }

  return (
    <EditorShell art="/art/boardcedittip-1.svg" title="Link" jp="リンク" backIcon={EDIT[0]} onPage={status === "live"}>
      <label className="form-field"><span>What it says</span><input value={title} maxLength={60} placeholder="e.g. My zines on Booth" onChange={(e) => setTitle(e.target.value)} data-testid="link-title" /></label>
      <label className="form-field"><span>Web address</span>
        <input value={url} inputMode="url" autoCapitalize="none" autoCorrect="off" spellCheck={false} maxLength={2000} placeholder="https://…" onChange={(e) => setUrl(e.target.value)} data-testid="link-url" /></label>
      {"url" in safe && <p className="hint" style={{ margin: 0 }} data-testid="link-host">Opens {linkHost(safe.url)} in a new tab. Visitors see the site&apos;s name before they tap.</p>}
      <fieldset className="form-field" style={{ gap: 8 }}>
        <legend>Icon (optional)</legend>
        <div role="radiogroup" aria-label="Icon" className="link-icons">
          <button type="button" role="radio" aria-checked={icon === null} className="link-icon press" onClick={() => setIcon(null)} data-testid="link-icon-none"><span>None</span></button>
          {LINK_ICONS.map((k) => (
            <button key={k} type="button" role="radio" aria-checked={icon === k} aria-label={LINK_ICON_NAME[k]} title={LINK_ICON_NAME[k]} className="link-icon press" onClick={() => setIcon(k)} data-testid={`link-icon-${k}`}>
              <Svg svg={LINK_ICON[k]} />
            </button>
          ))}
        </div>
      </fieldset>
      <p className="hint" style={{ margin: 0 }}>A link takes no payment: it sends people to your shop elsewhere, your videos, a newsletter or a chat group. Only web addresses (https:// or http://) can be linked.</p>
      {(error ?? (title || url ? problem : null)) && <div className="alert" role="alert">{error ?? problem}</div>}
      <button type="button" className="btn" disabled={busy || Boolean(problem)} onClick={() => void handleSave("live")} data-testid="link-save">
        {status === "live" ? "Save link" : "Save and put it on my page"}<Svg svg={EDIT[2]} />
      </button>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
        {status === "live" && <button type="button" className="btn second plain" disabled={busy} onClick={() => void handleSave("hidden")}>Hide from page</button>}
        <RemoveBlock id={id} title={title || "this link"} disabled={busy} style={{ gridColumn: status === "live" ? undefined : "1 / -1" }} onRemoved={() => exit("removed")} onError={setError} />
      </div>
    </EditorShell>
  );
}
