"use client";

import { useEffect, useState } from "react";
import { friendlyError, PersonError } from "@/lib/person-error";

type State = "checking" | "unsupported" | "ios-install" | "off" | "on" | "denied" | "unavailable";

/** base64url (VAPID public key) to the bytes PushManager.subscribe wants. */
function keyBytes(b64url: string): Uint8Array<ArrayBuffer> {
  const b64 = b64url.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (b64url.length % 4)) % 4);
  const raw = atob(b64);
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

/**
 * Turn notifications on in this browser: Tsunagu tells you when money waits for you, a request
 * needs you, your request was delivered, or a membership is due. Nothing else.
 */
export function NotifyCard() {
  const [state, setState] = useState<State>("checking");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    void (async () => {
      const ios = /iPhone|iPad|iPod/.test(navigator.userAgent);
      if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
        if (alive) setState(ios ? "ios-install" : "unsupported");
        return;
      }
      const key = (await (await fetch("/api/push/subscribe").catch(() => null))?.json().catch(() => null)) as { publicKey?: string | null } | null;
      if (!key?.publicKey) { if (alive) setState("unavailable"); return; }
      const reg = await navigator.serviceWorker.register("/sw.js").catch(() => null);
      const sub = await reg?.pushManager.getSubscription().catch(() => null);
      if (!alive) return;
      setState(Notification.permission === "denied" ? "denied" : sub ? "on" : "off");
    })();
    return () => { alive = false; };
  }, []);

  async function handleOn() {
    setBusy(true); setNote(null);
    try {
      if ((await Notification.requestPermission()) !== "granted") { setState("denied"); return; }
      const { publicKey } = (await (await fetch("/api/push/subscribe")).json()) as { publicKey: string | null };
      if (!publicKey) throw new PersonError("Notifications aren't set up on this server");
      const reg = await navigator.serviceWorker.register("/sw.js");
      await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) });
      const r = await fetch("/api/push/subscribe", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(sub.toJSON()) });
      if (!r.ok) throw new PersonError(((await r.json().catch(() => ({}))) as { error?: string }).error ?? "That didn't work");
      setState("on");
    } catch (e) {
      setNote(friendlyError(e, "Notifications couldn't be turned on here."));
    } finally {
      setBusy(false);
    }
  }

  async function handleOff() {
    setBusy(true); setNote(null);
    const reg = await navigator.serviceWorker.getRegistration("/sw.js").catch(() => undefined);
    const sub = await reg?.pushManager.getSubscription().catch(() => null);
    if (sub) {
      await fetch("/api/push/subscribe", { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ endpoint: sub.endpoint }) }).catch(() => null);
      await sub.unsubscribe().catch(() => false);
    }
    setState("off"); setBusy(false);
  }

  async function handleTest() {
    setBusy(true); setNote(null);
    const r = await fetch("/api/push/test", { method: "POST" }).catch(() => null);
    setNote(r?.ok ? "Sent. It should appear in a moment." : "It didn't send. Turn notifications off and on again.");
    setBusy(false);
  }

  if (state === "checking" || state === "unsupported" || state === "unavailable") return null;
  return (
    <div className="card" style={{ gap: 8 }} data-testid="notify-card" data-state={state}>
      <strong>{state === "on" ? "Notifications on" : "Get told when money waits for you"}</strong>
      <span className="sub">
        {state === "ios-install" ? "On iPhone, add Tsunagu to your Home Screen first (Share, then Add to Home Screen), then open it from there."
          : state === "denied" ? "This browser blocks notifications from Tsunagu. To allow them, tap the icon beside the web address, open the site settings and switch Notifications on, then reload."
          : "A payment that waits for you, a request to deliver, a delivery for you, a membership to renew. Nothing else."}
      </span>
      {state === "off" && <button type="button" className="btn second plain small" disabled={busy} onClick={handleOn}>Turn on notifications</button>}
      {state === "on" && (
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button type="button" className="btn second plain small" disabled={busy} onClick={handleTest}>Send a test</button>
          <button type="button" className="btn second plain small" disabled={busy} onClick={handleOff}>Turn off</button>
        </div>
      )}
      {note && <span className="sub" role="status">{note}</span>}
    </div>
  );
}
