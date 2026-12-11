"use client";

import { BlockShareTools } from "./BlockShare";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createContext, useContext, type ReactNode } from "react";
import { SceneImg, tileVar } from "../../../_ui/SceneArt";
import { useShellHandle } from "../../../_ui/ShellNav";
import { Svg } from "../../../_ui/Svg";

/**
 * Where a block editor is shown. On its own page (the phone flow) it has the board's scene and
 * goes back home when done. Inside the desktop builder's middle pane (board S_DeskBuilder) the
 * builder draws the heading, and saving or removing tells the builder instead of leaving.
 */
export interface EditorPane {
  onDone(outcome: "saved" | "removed"): void;
}

export const EditorPaneContext = createContext<EditorPane | null>(null);

/** What an editor calls once a save or a removal has gone through. */
export function useEditorExit(): (outcome: "saved" | "removed") => void {
  const pane = useContext(EditorPaneContext);
  const router = useRouter();
  return (outcome) => {
    if (pane) { pane.onDone(outcome); return; }
    router.push("/home");
    router.refresh();
  };
}

type Props = { art: string; title: string; jp: string; backIcon: string; children: ReactNode;
  /** The block is on her page now (live); otherwise the preview says it isn't there yet. */
  onPage?: boolean;
  /** Apps-only blocks are never on the page. */
  appsOnly?: boolean };

/** The public page as fans see it, framed at phone width beside the form on a wide screen. */
function EditorPreview({ handle, onPage, appsOnly }: { handle: string; onPage: boolean; appsOnly: boolean }) {
  return (
    <aside className="editor-preview" aria-label="Your page as fans see it">
      <span className="editor-preview-title"><span className="db-live-dot" aria-hidden="true" />Your page as fans see it</span>
      {/* The preview is the real page, so a block that isn't live yet isn't in it: say so above it
          instead of showing a page without it as if that were the result (creator audit P2-10). */}
      {(appsOnly || !onPage) && (
        <p className="editor-preview-note" data-testid="editor-preview-note">{appsOnly
          ? "Apps-only: this never shows on your page. Apps find it at your page's API address."
          : "This block isn't on your page yet. Save and put it on your page, and it shows here."}</p>
      )}
      <div className="editor-preview-phone">
        {/* Eager: a lazy frame that first renders hidden (phone width) stayed blank once widened. */}
        <iframe src={`/${handle}?preview=1`} title={`Preview of tsunagu/${handle}`} tabIndex={-1} />
      </div>
      <span className="sub">Saved changes show here and on your page.</span>
    </aside>
  );
}

/**
 * The editor's frame: the board's scene and title on a phone, just the form inside the builder.
 * On a wide screen its own page has the sidebar of every creator screen and, from the builder's
 * width, the live page beside the form (visual audit P1 #3).
 */
export function EditorShell({ art, title, jp, backIcon, children, onPage = true, appsOnly = false }: Props) {
  const pane = useContext(EditorPaneContext);
  const handle = useShellHandle();
  if (pane) return <div className="pane-form">{children}<BlockShareTools /></div>;
  return (
    <div className="phone editor-page">
      <header className="edit-scene" style={tileVar(art)}>
        <SceneImg art={art} />
        <Link href="/home" aria-label="Back" className="round-btn press top-left"><Svg svg={backIcon} /></Link>
        <div className="edit-title"><h1 className="display">{title}</h1><span lang="ja">{jp}</span></div>
      </header>
      <main className="pocket-body editor-main" style={{ borderTop: 0 }}>
        <div className="editor-form">{children}<BlockShareTools /></div>
        {handle && <EditorPreview handle={handle} onPage={onPage} appsOnly={appsOnly} />}
      </main>
    </div>
  );
}
