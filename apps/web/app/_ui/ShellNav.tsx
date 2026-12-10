"use client";

import { usePathname } from "next/navigation";
import { createContext, useContext, type ReactNode } from "react";
import { CreatorNav } from "./CreatorNav";

/** Which sidebar tab a screen belongs to, by its address. */
function tabOf(path: string): "home" | "add" | "money" {
  if (path.startsWith("/home/add")) return "add";
  if (/^\/(money|pocket|clubs|settle)(\/|$)/.test(path) || /^\/home\/(stats|invoices)(\/|$)/.test(path)) return "money";
  return "home";
}

/** The signed-in person's handle, for screens inside the creator frame (an editor's live preview). */
const ShellHandle = createContext<string | null>(null);

export function useShellHandle(): string | null {
  return useContext(ShellHandle);
}

/** The desktop sidebar of the creator frame; it stays mounted as she moves between its screens. */
export function ShellNav({ handle, children }: { handle: string | null; children: ReactNode }) {
  return (
    <ShellHandle.Provider value={handle}>
      {children}
      <CreatorNav current={tabOf(usePathname())} handle={handle} deskOnly />
    </ShellHandle.Provider>
  );
}
