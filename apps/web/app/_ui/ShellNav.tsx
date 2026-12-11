"use client";

import { usePathname } from "next/navigation";
import { createContext, useContext, type ReactNode } from "react";
import { CreatorNav } from "./CreatorNav";
import { FanNav, type FanTab } from "./FanNav";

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

/** A fan's tab, by its address (ADR-170). */
function fanTabOf(path: string): FanTab | null {
  if (path.startsWith("/pocket/purchases") || path.startsWith("/shop-orders")) return "purchases";
  if (/^\/(pocket|clubs|settle)(\/|$)/.test(path)) return "pocket";
  return path === "/home" ? "home" : null;
}

/**
 * The desktop sidebar of the signed-in frame; it stays mounted as she moves between its screens. A
 * creator gets her tools; a fan (no page, ADR-170) gets home, purchases and pocket, never a creator's.
 */
export function ShellNav({ handle, children }: { handle: string | null; children: ReactNode }) {
  const path = usePathname();
  return (
    <ShellHandle.Provider value={handle}>
      {children}
      {handle ? <CreatorNav current={tabOf(path)} handle={handle} deskOnly /> : <FanNav current={fanTabOf(path)} deskOnly />}
    </ShellHandle.Provider>
  );
}
