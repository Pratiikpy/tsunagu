import Link from "next/link";
import { Svg } from "../../_ui/Svg";

const BACK = '<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg>';

/**
 * The header shared by the settings pages: the page's illustration with a way back, and the title
 * below it (the illustrations have characters where an overlaid title would sit).
 */
export function SettingsHeader({ title, jp, back, art = "/art/c_settings-1.svg" }: { title: string; jp: string; back: string; art?: string }) {
  return (
    <>
      <header className="settings-head">
        <img src={art} alt="" width={390} height={122} />
        <Link href={back} aria-label="Back" className="round-btn press" style={{ position: "absolute", left: 20, top: 14 }}>
          <Svg svg={BACK} />
        </Link>
      </header>
      <div className="settings-title">
        <h1 className="display">{title}</h1>
        <span lang="ja" aria-hidden="true">{jp}</span>
      </div>
    </>
  );
}
