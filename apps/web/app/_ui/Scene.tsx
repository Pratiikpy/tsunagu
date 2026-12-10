import Link from "next/link";
import type { ReactNode } from "react";
import { SceneImg, tileVar } from "./SceneArt";
import { Svg } from "./Svg";

const BACK = '<svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg>';

export type Seal = { en: string; ja: string };

type Props = {
  /** Height of the scene as drawn on the 390 px board. */
  height: number;
  /** The scene's background colour (a palette token). */
  bg: string;
  /** A full-width tile pattern: an SVG drawn to fill any box (see public/art/*-bg.svg). */
  pattern?: string;
  patternOpacity?: number;
  /** A pattern layer drawn as a 390 px board illustration; it is stretched to cover wider screens. */
  patternArt?: string;
  /** The illustration, drawn 390 px wide; it stays centred and unscaled. */
  art?: string;
  back?: { href: string; label: string };
  /** A short vertical Japanese tag at the top right. */
  tate?: string;
  /** A red hanko seal for the screen's status, overlapping the scene's lower edge. */
  seal?: Seal;
  children?: ReactNode;
};

/**
 * The illustrated scene at the top of a screen (design boards V3Held, V3Filled, V3Refund, F_AskHeld,
 * F_ClubJoined and others): pattern, characters, a way back, a vertical tag and a status seal.
 */
export function Scene({ height, bg, pattern, patternOpacity = 0.5, patternArt, art, back, tate, seal, children }: Props) {
  return (
    <>
      <header className="scene-head" style={{ height, backgroundColor: bg, ...(patternArt ? tileVar(patternArt) : undefined) }}>
        {pattern && <span className="scene-pattern" style={{ backgroundImage: `url(${pattern})`, opacity: patternOpacity }} />}
        {patternArt && <img className="scene-pattern-art" src={patternArt} alt="" />}
        {art && <img className="scene-art" src={art} alt="" width={390} height={height} />}
        {back && <Link href={back.href} aria-label={back.label} className="round-btn press top-left"><Svg svg={BACK} /></Link>}
        {tate && <span lang="ja" aria-hidden="true" className="tate-tag display">{tate}</span>}
        {children}
      </header>
      {seal && <SceneSeal seal={seal} />}
    </>
  );
}

/** The status seal on its own, for screens whose scene is drawn differently. */
export function SceneSeal({ seal }: { seal: Seal }) {
  return (
    <div className="scene-seal" aria-hidden="true">
      <div className={`hanko${seal.en.length > 6 ? " long" : ""}`}><span className="display">{seal.en}</span><span lang="ja">{seal.ja}</span></div>
    </div>
  );
}

/** The scene with the screen's title written over it (design boards C_EditTip, C_Invoices, C_Stats and others). */
export function TitleScene({ title, jp, sub, ...scene }: Props & { title: string; jp?: string; sub?: string }) {
  return (
    <Scene {...scene}>
      <div className="scene-title">
        {/* A long title is set smaller so it stays inside the band, clear of the back button (QA area H). */}
        <h1 className={`display${title.length > 30 ? " long" : ""}`}>{title}</h1>
        {jp && <span lang="ja">{jp}</span>}
        {sub && <span className="scene-title-sub">{sub}</span>}
      </div>
    </Scene>
  );
}

/**
 * A creator screen's header (design boards C_EditTip, C_Invoices, C_NewInvoice, C_Stats, C_Orders):
 * the board's scene, drawn 390 wide with its own pattern, scaled to the screen; the title on it.
 */
export function EditHeader({ art, back, title, jp, bg = "var(--sakura-light)", beside = false }: { art: string; back: { href: string; label: string }; title: string; jp: string; bg?: string; beside?: boolean }) {
  return (
    <header className="edit-scene" style={{ backgroundColor: bg, ...tileVar(art) }}>
      <SceneImg art={art} />
      <Link href={back.href} aria-label={back.label} className="round-btn press top-left"><Svg svg={BACK} /></Link>
      <div className={`edit-title${beside ? " beside-back" : ""}`}><h1 className="display">{title}</h1><span lang="ja">{jp}</span></div>
    </header>
  );
}
