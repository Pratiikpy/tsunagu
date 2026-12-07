import Link from "next/link";
import { ICONS as NAV } from "../_boards/C_EmptyHome";
import { Svg } from "./Svg";

type Tab = "home" | "page" | "add" | "money";

/** The creator's bottom bar (design boards C_EmptyHome and V3Builder). */
export function CreatorNav({ current, handle }: { current: Tab; handle: string }) {
  const tabs: Array<{ id: Tab; label: string; href: string; icon: string }> = [
    { id: "home", label: "Home", href: "/home", icon: NAV[9] },
    { id: "page", label: "My page", href: `/${handle}`, icon: NAV[10] },
    { id: "add", label: "Add", href: "/home/add", icon: NAV[11] },
    { id: "money", label: "Money", href: "/money", icon: NAV[12] },
  ];
  return (
    <nav aria-label="Main" className="creator-nav">
      {/* Shown on the desktop rail only (globals.css): the boards' logo at the top. */}
      <Link href="/home" aria-label="つなぐ, Tsunagu home" className="nav-logo press"><span lang="ja">つなぐ</span></Link>
      {tabs.map((t) => (
        <Link key={t.id} href={t.href} aria-current={t.id === current ? "page" : undefined}><Svg svg={t.icon} />{t.label}</Link>
      ))}
    </nav>
  );
}
