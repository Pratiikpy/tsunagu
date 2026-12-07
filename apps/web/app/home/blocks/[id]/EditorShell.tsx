"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { createContext, useContext, type ReactNode } from "react";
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

type Props = { art: string; title: string; jp: string; backIcon: string; children: ReactNode };

/** The editor's frame: the board's scene and title on a phone, just the form inside the builder. */
export function EditorShell({ art, title, jp, backIcon, children }: Props) {
  const pane = useContext(EditorPaneContext);
  if (pane) return <div className="pane-form">{children}</div>;
  return (
    <div className="phone">
      <header className="edit-scene">
        <img src={art} alt="" />
        <Link href="/home" aria-label="Back" className="round-btn press top-left"><Svg svg={backIcon} /></Link>
        <div className="edit-title"><h1 className="display">{title}</h1><span lang="ja">{jp}</span></div>
      </header>
      <main className="pocket-body" style={{ borderTop: 0, gap: 14 }}>
        {children}
      </main>
    </div>
  );
}
