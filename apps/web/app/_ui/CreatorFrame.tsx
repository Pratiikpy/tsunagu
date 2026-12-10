import type { ReactNode } from "react";
import { currentUser } from "@/lib/server";
import { ShellNav } from "./ShellNav";

/**
 * The frame around every signed-in screen of one's own (layouts of /home, /money, /pocket and the
 * rest): on a desktop, one sidebar that stays put while she moves between them (shell.css; visual
 * audit 10 Dec, P1 #3). On a phone it adds nothing: screens keep their own tab bar or none.
 * Signed out (a shared tab's join link), there is no sidebar and the screen stays a phone card.
 */
export async function CreatorFrame({ children }: { children: ReactNode }) {
  const user = await currentUser();
  if (!user) return children;
  return (
    <div className="creator-frame">
      <ShellNav handle={user.handle}>{children}</ShellNav>
    </div>
  );
}
