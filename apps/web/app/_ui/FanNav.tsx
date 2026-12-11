import Link from "next/link";
import { ICONS as NAV } from "../_boards/C_EmptyHome";
import { BLOCK_ICON } from "./kindIcons";
import { Svg } from "./Svg";

export type FanTab = "home" | "purchases" | "pocket";

/**
 * The fan's bar (ADR-170): their home, what they bought, their pocket. Same look and places as the
 * creator's bar (shell.css), with none of a creator's tools; on a desktop it is the sidebar.
 */
export function FanNav({ current, deskOnly = false }: { current: FanTab | null; deskOnly?: boolean }) {
  const tabs: Array<{ id: FanTab; label: string; href: string; icon: string }> = [
    { id: "home", label: "Home", href: "/home", icon: NAV[9] as string },
    // My purchases is built by the "features" work (agreed path /pocket/purchases).
    { id: "purchases", label: "Purchases", href: "/pocket/purchases", icon: BLOCK_ICON.shop_item },
    { id: "pocket", label: "Pocket", href: "/pocket", icon: NAV[12] as string },
  ];
  return (
    <nav aria-label="Main" className={deskOnly ? "creator-nav fan-nav rail-only" : "creator-nav fan-nav"}>
      <Link href="/home" aria-label="つなぐ, Tsunagu home" className="nav-logo press"><span lang="ja">つなぐ</span></Link>
      {tabs.map((t) => (
        <Link key={t.id} href={t.href} aria-current={t.id === current ? "page" : undefined}><Svg svg={t.icon} />{t.label}</Link>
      ))}
    </nav>
  );
}
