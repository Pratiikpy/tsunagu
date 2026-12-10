"use client";

import { usePathname } from "next/navigation";
import { CreatorNav } from "./CreatorNav";

/** Which sidebar tab a screen belongs to, by its address. */
function tabOf(path: string): "home" | "add" | "money" {
  if (path.startsWith("/home/add")) return "add";
  if (/^\/(money|pocket|clubs|settle)(\/|$)/.test(path) || /^\/home\/(stats|invoices)(\/|$)/.test(path)) return "money";
  return "home";
}

/** The desktop sidebar of the creator frame; it stays mounted as she moves between its screens. */
export function ShellNav({ handle }: { handle: string | null }) {
  return <CreatorNav current={tabOf(usePathname())} handle={handle} deskOnly />;
}
