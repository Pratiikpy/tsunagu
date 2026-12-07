"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ICONS as LD } from "../_boards/V3Landing";
import { Svg } from "../_ui/Svg";

type Check = { name: string; available: boolean; reason?: string };

/**
 * "Claim your link" (board V3Landing): the name is checked as it is typed, the same check the
 * sign-up uses, and Claim hands it to the sign-up flow, which asks for a passkey.
 */
export function ClaimLink({ id }: { id: string }) {
  const router = useRouter();
  const [handle, setHandle] = useState("");
  const [check, setCheck] = useState<Check | null>(null);
  const clean = handle.trim().toLowerCase().replace(/^tsunagu\//, "");
  const valid = /^[a-z0-9_]{3,30}$/.test(clean);

  useEffect(() => {
    if (!valid) return;
    const ctrl = new AbortController();
    const timer = setTimeout(() => {
      fetch(`/api/handles?h=${encodeURIComponent(clean)}`, { signal: ctrl.signal })
        .then((r) => (r.ok ? (r.json() as Promise<{ available: boolean; reason?: string }>) : null))
        .then((j) => { if (j) setCheck({ name: clean, available: Boolean(j.available), reason: j.reason }); })
        .catch(() => undefined);
    }, 350);
    return () => { clearTimeout(timer); ctrl.abort(); };
  }, [clean, valid]);

  const known = valid && check?.name === clean ? check : null;
  const hint = handle && !valid ? "3 to 30 letters, numbers or _"
    : known && !known.available ? (known.reason ?? "Someone already has this name. Try another.")
    : known ? `tsunagu/${known.name} is free to claim. Setting up takes a passkey and one top-up.`
    : "Free to claim. Setting up takes a passkey and one top-up.";

  return (
    <form className="ld-claim" onSubmit={(e) => { e.preventDefault(); router.push(valid ? `/start?h=${encodeURIComponent(clean)}` : "/start"); }}>
      <label htmlFor={id} className="ld-claim-label">Claim your link</label>
      <div className="ld-claim-row">
        <div className="ld-claim-field">
          <span className="ld-claim-prefix" aria-hidden="true">tsunagu/</span>
          <input id={id} value={handle} onChange={(e) => setHandle(e.target.value)} placeholder="yourname" autoCapitalize="none" autoCorrect="off" autoComplete="off" spellCheck={false} maxLength={38} aria-describedby={`${id}-hint`} />
          {known && <span className={`ld-claim-chip${known.available ? "" : " taken"}`} aria-hidden="true">{known.available ? <><Svg svg={LD[13]} />Available</> : "Taken"}</span>}
        </div>
        <button type="submit" className="btn ld-claim-btn">Claim it<Svg svg={LD[14]} /></button>
      </div>
      <span id={`${id}-hint`} className={`ld-claim-hint${known && !known.available ? " taken" : ""}`} aria-live="polite">
        {hint}
      </span>
    </form>
  );
}
