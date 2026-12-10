"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Svg } from "../_ui/Svg";

const CLOSE = '<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.8" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>';
const CHEVRON = '<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 5l7 7-7 7"/></svg>';

type Props = {
  /** For tests and the row: "rusd" or "lightning". */
  id: string;
  title: string;
  /** One line under the title: what it is, or what it holds now. */
  line: string;
  icon: ReactNode;
  tint: string;
  /** Money is held in it: the panel shows in the pocket itself, like the CKB balance. */
  holding: boolean;
  children: ReactNode;
};

/**
 * Something the pocket can also do (hold RUSD, take Lightning payments), shown as a compact row
 * that opens a sheet with the detail (visual audit P1 #5: these were two large cards above Add
 * money and Take money out). Once it holds money, its panel sits in the pocket itself. The panel
 * stays mounted in one place either way, so a wallet step under way survives closing the sheet.
 */
export function PocketExtra({ id, title, line, icon, tint, holding, children }: Props) {
  const [open, setOpen] = useState(false);
  // Once shown in the pocket, it stays there for this visit (a take-out's "on its way" note included).
  const [inline, setInline] = useState(holding);
  if (holding && !inline) setInline(true);
  const titleId = useId();
  const sheet = useRef<HTMLDivElement>(null);
  const row = useRef<HTMLButtonElement>(null);
  const asSheet = !inline;

  useEffect(() => {
    if (!open || !asSheet) return;
    sheet.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, asSheet]);

  function close() {
    setOpen(false);
    row.current?.focus();
  }

  return (
    <>
      {asSheet ? (
        <button ref={row} type="button" className="extra-row press" data-testid={`${id}-row`} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}>
          <span className="dot" style={{ background: tint }}>{icon}</span>
          <span className="grow"><strong>{title}</strong><span className="sub">{line}</span></span>
          <Svg svg={CHEVRON} />
        </button>
      ) : null}
      <div className={asSheet ? "sheet-overlay" : "extra-inline"} hidden={asSheet && !open}
        onClick={asSheet ? (e) => { if (e.target === e.currentTarget) close(); } : undefined}>
        <div ref={sheet} className={asSheet ? "bottom-sheet extra-sheet" : "extra-body"} {...(asSheet ? { role: "dialog", "aria-modal": true, "aria-labelledby": titleId, tabIndex: -1 } : {})}>
          {asSheet && (
            <div className="extra-sheet-head">
              <span className="sheet-grip" aria-hidden="true" />
              <h2 id={titleId} className="display">{title}</h2>
              <button type="button" className="round-btn press" aria-label="Close" onClick={close}><Svg svg={CLOSE} /></button>
            </div>
          )}
          {children}
        </div>
      </div>
    </>
  );
}
