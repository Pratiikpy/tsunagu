"use client";

import { suggestHandle } from "@tsunagu/core";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ICONS as LD } from "../_boards/V3Landing";
import { Svg } from "../_ui/Svg";

type Check = { name: string; available: boolean; reason?: string };

/**
 * "Claim your link" (board V3Landing): the name is checked as it is typed, the same check the
 * sign-up uses, and Claim hands it to the sign-up flow, which asks for a passkey. What a link can't
 * carry (spaces, capitals, symbols) is turned into the name it becomes, and the hint says so.
 */
export function ClaimLink({ id, minPocket }: { id: string; minPocket: string }) {
  const router = useRouter();
  const [handle, setHandle] = useState("");
  const [check, setCheck] = useState<Check | null>(null);
  const typed = handle.trim().replace(/^tsunagu\//i, "");
  const clean = suggestHandle(handle);
  const changed = typed !== "" && clean !== typed;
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
  // What it takes to get paid, said before the passkey step rather than after (site audit P2 #20).
  const toGetPaid = `To get paid, you'll open a pocket with ${minPocket} CKB of your own.`;
  const becomes = changed && clean ? `Links use only a–z, 0–9 and _, so this becomes mytsunagu.online/${clean}. ` : "";
  const hint = handle && !valid ? (becomes ? `${becomes}A link needs 3 to 30 of them.` : "3 to 30 letters, numbers or _")
    : known && !known.available ? `${becomes}${known.reason ?? "Someone already has this name. Try another."}`
    : known ? `${becomes}${becomes ? "It's" : `mytsunagu.online/${known.name} is`} free to claim. ${toGetPaid}`
    : becomes || `Free to claim. ${toGetPaid}`;

  function handleSubmit() {
    const q = new URLSearchParams();
    if (clean) q.set("h", clean);
    if (changed) q.set("typed", typed.slice(0, 40));
    const s = q.toString();
    router.push(s ? `/start?${s}` : "/start");
  }

  return (
    <form className="ld-claim" onSubmit={(e) => { e.preventDefault(); handleSubmit(); }}>
      <label htmlFor={id} className="ld-claim-label">Claim your link</label>
      <div className="ld-claim-row">
        <div className="ld-claim-field">
          <span className="ld-claim-prefix" aria-hidden="true">tsunagu/</span>
          <input id={id} value={handle} onChange={(e) => setHandle(e.target.value)} placeholder="yourname" autoCapitalize="none" autoCorrect="off" autoComplete="off" spellCheck={false} maxLength={38} aria-describedby={`${id}-hint`} />
          {known && <span className={`ld-claim-chip${known.available ? "" : " taken"}`} aria-hidden="true">{known.available ? <><Svg svg={LD[13]} />Available</> : "Taken"}</span>}
        </div>
        <button type="submit" className="btn ld-claim-btn">Claim it<Svg svg={LD[14]} /></button>
      </div>
      <span id={`${id}-hint`} className={`ld-claim-hint${known && !known.available ? " taken" : ""}`} aria-live="polite" data-testid="claim-hint">
        {hint}
      </span>
    </form>
  );
}
