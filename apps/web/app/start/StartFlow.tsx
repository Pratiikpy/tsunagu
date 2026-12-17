"use client";

import { startRegistration, WebAuthnError } from "@simplewebauthn/browser";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { RegistrationResponseJSON } from "@simplewebauthn/browser";
import { createDeviceKitKey } from "@/lib/device-kit";
import { forgetUnusedPasskey, passkeyReallyLocksBackup } from "@/lib/passkey-backup";
import { WeakPasskey } from "./WeakPasskey";
import { formatCkb, MIN_POCKET_FUNDING_SHANNONS } from "@tsunagu/core";
import { browserTimeZone } from "@/lib/browser-time-zone";
import { Art } from "../Art";
import { friendlyError, PersonError } from "@/lib/person-error";
import { checkHandle } from "@/lib/handle-check";

type Availability = { state: "idle" | "checking" } | { state: "ok" } | { state: "no"; reason: string } | { state: "unknown"; retryInMs: number };

/** Friendly words for what went wrong; never a stack trace. */
function explain(e: unknown): string {
  if (e instanceof WebAuthnError && e.code === "ERROR_CEREMONY_ABORTED") return "You closed the prompt. Your link is still free, so try again when you're ready.";
  if (e instanceof Error && e.name === "NotAllowedError") return "You closed the prompt. Your link is still free, so try again when you're ready.";
  // Signing up makes a new passkey: a device that can't make one is not "missing your passkey" (QA area H).
  if (e instanceof Error && (e.name === "NotSupportedError" || /not supported|no available authenticator/i.test(e.message)))
    return "This browser can't make a passkey. Open this page in Chrome, Safari or Edge on a recent phone or computer. Your link is still free.";
  return friendlyError(e, "Something went wrong. Your link is still free; please try again.");
}

async function post<T>(url: string, body: unknown): Promise<T> {
  const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const j = (await r.json().catch(() => ({}))) as { error?: string };
  if (!r.ok) throw new PersonError(j.error ?? "Something went wrong. Please try again.");
  return j as T;
}

/** Each keystroke as a link can carry it: spaces, dots and hyphens become _, other symbols are left out. */
function linkSafe(raw: string): string {
  return raw.toLowerCase().replace(/[\s.-]/g, "_").replace(/[^a-z0-9_]/g, "");
}

/**
 * Step 1 (claim the link) and step 2 (make the key). `typed` is what someone typed on the landing
 * page before it was made link-safe, so this screen can say what it became and why.
 */
export function StartFlow({ initialHandle = "", typed = "", returnTo = null, claimOnly = false }: { initialHandle?: string; typed?: string; /** Where to go once the look is picked (an invite opened signed out). */ returnTo?: string | null;
  /** Signed in already, as a fan: becoming a creator claims the link for this account, no new passkey (ADR-170). */ claimOnly?: boolean }) {
  const router = useRouter();
  const [step, setStep] = useState<1 | 2>(1);
  const [handle, setHandle] = useState(initialHandle);
  const [changedNote, setChangedNote] = useState<string | null>(typed && typed !== initialHandle
    ? `“${typed}” became ${initialHandle ? `mytsunagu.online/${initialHandle}` : "nothing usable"}: links use only lowercase letters, numbers and _.` : null);
  const [avail, setAvail] = useState<Availability>({ state: "idle" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** A passkey just made that can sign in but can't lock a pocket's backup. */
  const [weak, setWeak] = useState<{ response: RegistrationResponseJSON; rpId: string } | null>(null);

  useEffect(() => {
    if (!handle) { setAvail({ state: "idle" }); return; }
    setAvail({ state: "checking" });
    // Only the server's answer for this exact name counts: a slower answer for an earlier keystroke
    // is aborted, and a busy or unreachable server is retried, never shown as "Not available".
    const ctl = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const run = async (attempt: number) => {
      const r = await checkHandle(handle, attempt, ctl.signal).catch(() => null);
      if (!r || ctl.signal.aborted) return;
      setAvail(r);
      if (r.state === "unknown") timer = setTimeout(() => void run(attempt + 1), r.retryInMs);
    };
    timer = setTimeout(() => void run(1), 300);
    return () => { ctl.abort(); clearTimeout(timer); };
  }, [handle]);

  async function finish(response: RegistrationResponseJSON) {
    await post("/api/auth/register/verify", { response, handle, displayName: handle, timeZone: browserTimeZone() });
    router.push(returnTo ? `/look?next=${encodeURIComponent(returnTo)}` : "/look");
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
    setBusy(true); setError(null);
    try {
      const optionsJSON = await post<Parameters<typeof startRegistration>[0]["optionsJSON"]>("/api/auth/register/options", { handle, displayName: handle });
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

  /** Becoming a creator from a fan account: the link is claimed for the account already signed in. */
  async function claimForMe() {
    setBusy(true); setError(null);
    try {
      await post("/api/me/handle", { handle });
      router.push(returnTo ? `/look?next=${encodeURIComponent(returnTo)}` : "/look");
    } catch (e) {
      setError(friendlyError(e, "Something went wrong. Your link is still free; please try again."));
      setBusy(false);
    }
  }

  if (step === 2) {
    return (
      <div className="phone">
        <header className="scene">
          <img src="/art/key-header.svg" alt="" />
          <div className="top-left"><button type="button" className="home-pill press" onClick={() => setStep(1)} aria-label="Back"><Art name="back" /></button></div>
          <div className="top-right"><span className="chip"><Art name="step2" />Step 2 of 3</span></div>
          <span className="scene-tate" lang="ja" aria-hidden="true">かぎ</span>
        </header>
        <main className="body">
          <h1 className="title">Make your passkey</h1>
          <p className="lead">Use your face or fingerprint. No password, no secret words.</p>
          <div className="card">
            <span className="label">Only your passkey can</span>
            <ul className="points">
              <li><span className="tile"><Art name="acceptWaiting" /></span>Accept money that&apos;s waiting for you</li>
              <li><span className="tile"><Art name="confirmOrder" /></span>Confirm a group order when it fills</li>
              <li><span className="tile"><Art name="changePage" /></span>Change your page and who gets paid</li>
            </ul>
          </div>
          <span className="label">Works with what your phone already has</span>
          <div className="ways">
            <span className="pill"><Art name="face" />Face</span>
            <span className="pill"><Art name="fingerprint" />Fingerprint</span>
            <span className="pill"><Art name="screenLock" />Screen lock</span>
          </div>
          {error && <div className="alert" role="alert">{error}</div>}
          {weak && <WeakPasskey busy={busy} onRetry={retryKey} onKeep={keepHere} />}
          {!weak && <button type="button" className="btn" onClick={makeKey} disabled={busy}>
            <Art name="keyButton" />{busy ? "Making your passkey…" : "Make my passkey"}
          </button>}
          <p className="hint">It stays on your phone. A locked backup goes with your passkey, so even Tsunagu can&apos;t read it.</p>
        </main>
      </div>
    );
  }

  return (
    <div className="phone">
      <header className="scene">
        <img src="/art/claim-header.svg" alt="" />
        <div className="top-left"><Link href="/" aria-label="つなぐ, Tsunagu home" className="home-pill press"><span lang="ja">つなぐ</span></Link></div>
        <div className="top-right"><span className="chip"><Art name="step1" />{claimOnly ? "Step 1 of 2" : "Step 1 of 3"}</span></div>
        <span className="scene-tate" lang="ja" aria-hidden="true">はじめまして</span>
      </header>
      <main className="body">
        <div>
          <h1 className="title">Claim your link</h1>
          <p className="lead" style={{ margin: "4px 0 0" }}>{claimOnly ? "Make your own page: one link, every way to get paid." : "One link. Every way to get paid, including group orders where nobody is charged until the order fills."}</p>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 7 }}>
          <label htmlFor="claim-handle" className="label">Claim your link</label>
          <div className="field">
            <span className="prefix">mytsunagu.online/</span>
            <input id="claim-handle" type="text" autoComplete="off" spellCheck={false} autoCapitalize="none" maxLength={30}
              value={handle} onChange={(e) => {
                const raw = e.target.value;
                const safe = linkSafe(raw).slice(0, 30);
                // Once something typed was changed, the note stays until the field is emptied: a
                // later clean keystroke doesn't make the earlier change go away.
                const note = "Links use only lowercase letters, numbers and _, so spaces and symbols are changed or left out.";
                setChangedNote((prev) => (safe !== raw.toLowerCase() ? note : safe ? prev : null));
                setHandle(safe);
              }}
              aria-describedby="claim-status" placeholder="yourname" />
            <span aria-hidden="true">
              {avail.state === "ok" && <span className="pill ok"><Art name="tick" /><span className="pill-text">Available</span></span>}
              {(avail.state === "checking" || avail.state === "unknown") && <span className="pill wait"><span className="pill-text">Checking…</span></span>}
              {avail.state === "no" && <span className="pill no">Not available</span>}
            </span>
          </div>
          {/* The reason goes under the field so it never squeezes what the person typed. */}
          <p id="claim-status" className="field-note" aria-live="polite">
            {avail.state === "ok" ? <span className="sr-only">Available</span> : avail.state === "no" ? avail.reason : avail.state === "unknown" ? `Couldn't check just now; trying again in ${Math.max(1, Math.round(avail.retryInMs / 1000))} s. You can claim it anyway: it's checked again as you do.` : avail.state === "checking" ? <span className="sr-only">Checking…</span> : "Letters, numbers and underscores."}
          </p>
          {changedNote && <p className="field-note" data-testid="claim-changed">{changedNote}</p>}
        </div>
        <ul className="points">
          <li><span className="tile"><Art name="listPage" /></span>Tips, unlocks, group orders and more on one page.</li>
          <li><span className="tile"><Art name="listHeld" /></span>Group order money is held in each joiner&apos;s own pocket, and goes back if the order doesn&apos;t fill.</li>
          <li><span className="tile"><Art name="listClock" /></span>Your page is live in about a minute. To get paid, you&apos;ll open a pocket with {formatCkb(MIN_POCKET_FUNDING_SHANNONS)} CKB of your own.</li>
        </ul>
        {error && claimOnly && <div className="alert" role="alert">{error}</div>}
        <button type="button" className="btn" disabled={(avail.state !== "ok" && avail.state !== "unknown") || busy} onClick={() => (claimOnly ? void claimForMe() : setStep(2))}>
          {busy ? "Claiming…" : handle ? `Claim mytsunagu.online/${handle}` : "Claim your link"}
        </button>
        {claimOnly
          ? <Link href="/home" className="btn second">Not now</Link>
          : <Link href={returnTo ? `/signin?next=${encodeURIComponent(returnTo)}` : "/signin"} className="btn second"><Art name="signIn" />I already have a page</Link>}
      </main>
    </div>
  );
}
