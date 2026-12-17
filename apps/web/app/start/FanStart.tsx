"use client";

import { startRegistration, WebAuthnError } from "@simplewebauthn/browser";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { RegistrationResponseJSON } from "@simplewebauthn/browser";
import { createDeviceKitKey } from "@/lib/device-kit";
import { forgetUnusedPasskey, passkeyReallyLocksBackup } from "@/lib/passkey-backup";
import { WeakPasskey } from "./WeakPasskey";
import { browserTimeZone } from "@/lib/browser-time-zone";
import { friendlyError, PersonError } from "@/lib/person-error";
import { Art } from "../Art";

const NAME_MAX = 40;

type Props = {
  /** Where the fan was (a creator's treat, order, bill…); they go back there once their pocket is ready. */
  returnTo: string;
  /** That place in words ("Mika's treat"), when it could be named. */
  what: string | null;
  /** The creator it belongs to ("Mika"), when there is one. */
  creator: string | null;
  /** What the fan was doing there ("send a treat", "join"). */
  verb: string;
};

function explain(e: unknown): string {
  if (e instanceof WebAuthnError && e.code === "ERROR_CEREMONY_ABORTED") return "You closed the prompt. Nothing was made; try again when you're ready.";
  if (e instanceof Error && e.name === "NotAllowedError") return "You closed the prompt. Nothing was made; try again when you're ready.";
  if (e instanceof Error && (e.name === "NotSupportedError" || /not supported|no available authenticator/i.test(e.message)))
    return "This browser can't make a passkey. Open this page in Chrome, Safari or Edge on a recent phone or computer.";
  return friendlyError(e, "Something went wrong. Nothing was made; please try again.");
}

async function post<T>(url: string, body: unknown): Promise<T> {
  const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const j = (await r.json().catch(() => ({}))) as { error?: string };
  if (!r.ok) throw new PersonError(j.error ?? "Something went wrong. Please try again.");
  return j as T;
}

/**
 * Sign-up for someone who came to pay (ADR-170): the name creators see and a passkey, nothing else.
 * No link to claim, no page look and no public page. The pocket comes next, then straight back to
 * where they were, with what they had typed still there (ADR-171).
 */
export function FanStart({ returnTo, what, creator, verb }: Props) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** A passkey just made that can sign in but can't lock a pocket's backup. */
  const [weak, setWeak] = useState<{ response: RegistrationResponseJSON; rpId: string } | null>(null);
  const trimmed = name.trim();
  const ok = trimmed.length >= 1 && trimmed.length <= NAME_MAX;

  async function finish(response: RegistrationResponseJSON) {
    await post("/api/auth/register/verify", { response, fan: true, displayName: trimmed, timeZone: browserTimeZone() });
    router.push(`/start/pocket?next=${encodeURIComponent(returnTo)}`);
  }

  /** Keep this passkey and hold the backup key in this browser instead (ADR-230). */
  async function keepHere() {
    if (!weak) return;
    setBusy(true); setError(null);
    try {
      await createDeviceKitKey(weak.response.id);
      await finish(weak.response);
    } catch (e) { setError(explain(e)); setBusy(false); }
  }

  async function retryKey() {
    if (weak) await forgetUnusedPasskey(weak.rpId, weak.response.id);
    setWeak(null);
    await makeKey();
  }

  async function makeKey() {
    if (!ok) return;
    setBusy(true); setError(null);
    try {
      const optionsJSON = await post<Parameters<typeof startRegistration>[0]["optionsJSON"]>("/api/auth/register/options", { fan: true, displayName: trimmed });
      const response = await startRegistration({ optionsJSON });
      // A passkey that can't lock a backup could never open a pocket: say so now, before the account exists.
      const rpId = optionsJSON.rp.id ?? location.hostname;
      if (!(await passkeyReallyLocksBackup(response, rpId))) { setWeak({ response, rpId }); setBusy(false); return; }
      await finish(response);
    } catch (e) {
      setError(explain(e));
      setBusy(false);
    }
  }

  const who = creator ?? "creators";
  return (
    <div className="phone" data-testid="fan-start">
      <header className="scene">
        <img src="/art/key-header.svg" alt="" />
        <div className="top-left"><Link href={returnTo} className="home-pill press" aria-label={what ? `Back to ${what}` : "Back"}><Art name="back" /></Link></div>
        <div className="top-right"><span className="chip"><Art name="step1" />You · 1 of 2</span></div>
        <span className="scene-tate" lang="ja" aria-hidden="true">はじめまして</span>
      </header>
      <main className="body">
        <h1 className="title">{creator ? `Pay ${creator} from your own pocket` : "Pay from your own pocket"}</h1>
        <p className="lead">First your name and a passkey, then a few taps to set up your pocket. You come straight back{what ? ` to ${what}` : ""} to {verb}, with what you typed still there.</p>
        <div style={{ display: "flex", flexDirection: "column", gap: 7 }}>
          <label htmlFor="fan-name" className="label">Your name</label>
          <div className="field">
            <input id="fan-name" type="text" autoComplete="nickname" maxLength={NAME_MAX} value={name} disabled={busy}
              onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") void makeKey(); }}
              aria-describedby="fan-name-note" placeholder="e.g. Aiko" />
          </div>
          <p id="fan-name-note" className="field-note">What {who} see{creator ? "s" : ""} beside your treats and notes. You can still send anonymously each time.</p>
        </div>
        {error && <div className="alert" role="alert">{error}</div>}
        {weak && <WeakPasskey busy={busy} onRetry={retryKey} onKeep={keepHere} />}
        {!weak && <button type="button" className="btn" onClick={makeKey} disabled={busy || !ok}>
          <Art name="keyButton" />{busy ? "Making your passkey…" : "Make my passkey"}
        </button>}
        <div className="card">
          <span className="label">Your passkey</span>
          <ul className="points">
            <li><span className="tile"><Art name="face" /></span>Your face, fingerprint or screen lock approves each payment. No password.</li>
            <li><span className="tile"><Art name="listHeld" /></span>Only your passkey can move your money, so even Tsunagu can&apos;t.</li>
          </ul>
        </div>
        <Link href={`/signin?next=${encodeURIComponent(returnTo)}`} className="btn second"><Art name="signIn" />I already use Tsunagu</Link>
        <p className="hint">Want your own page to get paid? <Link href={`/start?creator=1&next=${encodeURIComponent(returnTo)}`}>Make a creator page instead</Link>.</p>
      </main>
    </div>
  );
}
