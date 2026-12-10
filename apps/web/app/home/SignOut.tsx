"use client";

import { useRouter } from "next/navigation";

/** Signing out: a quiet text button at the foot of Home and Settings, never a primary-sized one. */
export function SignOut() {
  const router = useRouter();
  return (
    <button type="button" className="link-btn sign-out" onClick={async () => { await fetch("/api/auth/logout", { method: "POST" }); router.push("/signin"); }}>
      Sign out
    </button>
  );
}
