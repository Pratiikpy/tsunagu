/**
 * A block made by tapping a kind on Add and never saved: opening an editor to look at it creates the
 * row (the editors save by id), so until the creator saves it, it is nobody's block. It is kept out of
 * her lists and reused the next time she taps the same kind (creator audit P2-11: peeking at "Pay as
 * you go" and "Access for apps" left a Draft and an Off block on Home for good).
 *
 * The mark is `unsaved: true` in the new row's config. Every editor's save writes the config through
 * its kind's `…ConfigToJson`, which keeps only known fields, so the first save removes it.
 */
export const UNSAVED_MARK = "unsaved";

export function withUnsavedMark(config: unknown): Record<string, unknown> {
  return { ...(config as Record<string, unknown>), [UNSAVED_MARK]: true };
}

export function isPristineDraft(b: { status: string; config: unknown; hasMedia: boolean }): boolean {
  const marked = typeof b.config === "object" && b.config !== null && (b.config as Record<string, unknown>)[UNSAVED_MARK] === true;
  return b.status === "draft" && marked && !b.hasMedia;
}
