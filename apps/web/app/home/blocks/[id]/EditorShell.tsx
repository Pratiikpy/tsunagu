"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { createContext, useContext, useEffect, type ReactNode } from "react";
import { SceneImg, tileVar } from "../../../_ui/SceneArt";
import { Svg } from "../../../_ui/Svg";
import { BUILDER_MEDIA, editorHref } from "@/lib/editor-href";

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

type Props = { art: string; title: string; jp: string; backIcon: string; children: ReactNode };

/**
 * The editor's frame: the board's scene and title on a phone, just the form inside the builder.
 * On a screen wide enough for the builder there is one place to edit a block, beside the live
 * preview: the editor's own page hands over to it (visual audit 10 Dec, P1 #3).
 */
export function EditorShell({ art, title, jp, backIcon, children }: Props) {
  const pane = useContext(EditorPaneContext);
  const router = useRouter();
  const { id } = useParams<{ id?: string }>();
  useEffect(() => {
    if (pane || !id || !window.matchMedia(BUILDER_MEDIA).matches) return;
    router.replace(editorHref(id));
  }, [pane, id, router]);
  if (pane) return <div className="pane-form">{children}</div>;
  return (
    <div className="phone">
      <header className="edit-scene" style={tileVar(art)}>
        <SceneImg art={art} />
        <Link href="/home" aria-label="Back" className="round-btn press top-left"><Svg svg={backIcon} /></Link>
        <div className="edit-title"><h1 className="display">{title}</h1><span lang="ja">{jp}</span></div>
      </header>
      <main className="pocket-body" style={{ borderTop: 0, gap: 14 }}>
        {children}
      </main>
    </div>
  );
}
