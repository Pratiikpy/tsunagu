import { notFound } from "next/navigation";
import { BoardSThemeMochi } from "../../../_boards/S_ThemeMochi";
import { BoardSThemeNotebook } from "../../../_boards/S_ThemeNotebook";
import { BoardV3Themes } from "../../../_boards/V3Themes";
import { BoardV3AddBlock } from "../../../_boards/V3AddBlock";
import { BoardCEditTip } from "../../../_boards/C_EditTip";
import { BoardV3Builder } from "../../../_boards/V3Builder";
import { BoardCEmptyHome } from "../../../_boards/C_EmptyHome";
import { BoardFEmpty } from "../../../_boards/F_Empty";
import { BoardV3Money } from "../../../_boards/V3Money";
import { BoardV3Page } from "../../../_boards/V3Page";
import { BoardV3Receipt } from "../../../_boards/V3Receipt";
import { BoardV3Treat } from "../../../_boards/V3Treat";
import { BoardV3Wall } from "../../../_boards/V3Wall";

const BOARDS = { S_ThemeMochi: BoardSThemeMochi, S_ThemeNotebook: BoardSThemeNotebook, V3Themes: BoardV3Themes, V3AddBlock: BoardV3AddBlock, C_EditTip: BoardCEditTip, V3Builder: BoardV3Builder, C_EmptyHome: BoardCEmptyHome, F_Empty: BoardFEmpty, V3Page: BoardV3Page, V3Treat: BoardV3Treat, V3Receipt: BoardV3Receipt, V3Money: BoardV3Money, V3Wall: BoardV3Wall } as const;

/** Development only: the converted design boards, exactly as designed, for side-by-side checks. */
export default async function BoardPreview({ params }: { params: Promise<{ name: string }> }) {
  if (process.env.DEV_CHAIN !== "true") notFound();
  const Board = BOARDS[(await params).name as keyof typeof BOARDS];
  if (!Board) notFound();
  return <Board />;
}
