"use client";

import { useRouter } from "next/navigation";

export function SignOut() {
  const router = useRouter();
  return (
    <button type="button" className="btn second" onClick={async () => { await fetch("/api/auth/logout", { method: "POST" }); router.push("/signin"); }}>
      Sign out
    </button>
  );
}
