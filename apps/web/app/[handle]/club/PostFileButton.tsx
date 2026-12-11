"use client";

import { useState } from "react";
import { openClubFile } from "@/lib/club-file-client";
import { friendlyError } from "@/lib/person-error";

/** Size as people read it: "820 KB", "3.4 MB". */
export function fileSize(bytes: number): string {
  return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** A club post's file (ADR-224): opened and decrypted in this browser, then offered to save. */
export function PostFileButton({ blockId, file }: { blockId: string; file: { assetId: string; fileName: string; bytes: number } }) {
  const [state, setState] = useState<{ kind: "idle" } | { kind: "busy" } | { kind: "ready"; url: string; fileName: string } | { kind: "error"; message: string }>({ kind: "idle" });
  async function handleOpen() {
    setState({ kind: "busy" });
    try {
      const opened = await openClubFile(blockId, file.assetId);
      setState({ kind: "ready", url: opened.url, fileName: opened.fileName });
    } catch (e) {
      setState({ kind: "error", message: friendlyError(e, "The file couldn't be opened. Try again.") });
    }
  }
  return (
    <div data-testid="post-file" style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) auto", gap: 8, alignItems: "center", padding: "10px 12px", border: "var(--outline)", borderRadius: 14, background: "var(--washi)" }}>
      <span style={{ minWidth: 0, overflowWrap: "anywhere" }}><strong>{file.fileName}</strong><span className="sub" style={{ display: "block" }}>{fileSize(file.bytes)} · for members</span></span>
      {state.kind === "ready"
        ? <a className="btn second small" href={state.url} download={state.fileName} data-testid="post-file-save">Save</a>
        : <button type="button" className="btn second small" disabled={state.kind === "busy"} onClick={() => void handleOpen()} data-testid="post-file-open">{state.kind === "busy" ? "Opening…" : "Open"}</button>}
      {state.kind === "error" && <p className="alert" role="alert" style={{ margin: 0, gridColumn: "1 / -1" }}>{state.message}</p>}
    </div>
  );
}
