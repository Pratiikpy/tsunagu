import Link from "next/link";
import { Svg } from "../../_ui/Svg";
import { SceneImg, tileVar } from "../../_ui/SceneArt";

const BACK = '<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg>';

/**
 * The header shared by the settings pages: the page's illustration with a way back. The title sits
 * on the scene where the design draws it there (C_Devices, C_Notifications), or below it where the
 * scene fills the space (C_Backup).
 */
export function SettingsHeader({ title, jp, back, art = "/art/c_settings-1.svg", overlay = false }: { title: string; jp: string; back: string; art?: string; overlay?: boolean }) {
  const heading = <><h1 className="display">{title}</h1><span lang="ja" aria-hidden="true">{jp}</span></>;
  return (
    <>
      <header className="settings-head" style={tileVar(art)}>
        <SceneImg art={art} />
        <Link href={back} aria-label="Back" className="round-btn press top-left">
          <Svg svg={BACK} />
        </Link>
        {overlay && <div className="edit-title settings-overlay">{heading}</div>}
      </header>
      {!overlay && <div className="settings-title">{heading}</div>}
    </>
  );
}
