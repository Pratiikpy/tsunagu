"use client";

import { useId } from "react";
import { Svg } from "./Svg";

const FILE = '<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3H7a2 2 0 00-2 2v14a2 2 0 002 2h10a2 2 0 002-2V8z"/><path d="M14 3v5h5"/></svg>';

type Props = {
  /** What the file is for; also the file input's accessible name. */
  label: string;
  /** The chosen or stored file in one line ("notes.txt · 2 KB"), or null for none yet. */
  chosen: string | null;
  /** Under the name: what to choose when nothing is chosen, or a note about the chosen file. */
  detail: string;
  accept?: string;
  /** Changes to clear the input after a file was used (its key). */
  resetKey?: string | number;
  onFile(file: File | null): void;
  detailTestId?: string;
};

/**
 * Choosing a file, in the sticker style of "Add a picture" (visual audit P2 #13): one row with the
 * file's name and size, and a Choose / Change button. The browser's own input stays in the page,
 * unseen but focusable, so the keyboard and screen readers reach it by its label.
 */
export function FilePicker({ label, chosen, detail, accept, resetKey, onFile, detailTestId }: Props) {
  const id = useId();
  return (
    <div className="form-field file-pick">
      <span id={`${id}-label`}>{label}</span>
      <input key={resetKey} id={id} type="file" accept={accept} aria-labelledby={`${id}-label`} aria-describedby={`${id}-detail`}
        onChange={(e) => onFile(e.target.files?.[0] ?? null)} />
      <label htmlFor={id} className="file-row press">
        <span className="tile"><Svg svg={FILE} /></span>
        <span className="grow">
          <strong>{chosen ?? "No file yet"}</strong>
          <span className="sub" id={`${id}-detail`} data-testid={detailTestId}>{detail}</span>
        </span>
        <span className="file-choose">{chosen ? "Change" : "Choose a file"}</span>
      </label>
    </div>
  );
}
