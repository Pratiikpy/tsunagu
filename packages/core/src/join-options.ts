/**
 * Group-order organizer tools (ADR-192): what an organizer asks each joiner (a choice such as a size
 * or colour, and where to reach or deliver to them), how many units one person may hold, and the
 * organizer's public track record. Pure rules; the server stores and enforces them.
 */

export interface JoinSetup {
  /** The choices a joiner picks one of, in the organizer's order; empty for none. */
  readonly options: readonly string[];
  /** What the choice is called: "Size", "Colour". */
  readonly optionLabel: string;
  /** What the organizer asks for: "Where should I send it?"; null asks nothing. */
  readonly contactPrompt: string | null;
  /** The most units one person may hold in this order. */
  readonly maxPerJoiner: number;
}

export const JOIN_OPTIONS_MAX = 12;
export const JOIN_OPTION_MAX_LENGTH = 40;
export const JOIN_LABEL_MAX_LENGTH = 30;
export const JOIN_PROMPT_MAX_LENGTH = 120;
export const JOIN_CONTACT_MAX_LENGTH = 300;
export const JOIN_MAX_PER_JOINER = 10;
export const SHIP_NOTE_MAX_LENGTH = 200;

export const NO_JOIN_SETUP: JoinSetup = { options: [], optionLabel: "Option", contactPrompt: null, maxPerJoiner: 1 };

const tidy = (s: string) => s.replace(/\s+/g, " ").trim();

/** The organizer's setup from a request body or stored config, or an error sentence. Missing means none. */
export function parseJoinSetup(raw: unknown): { setup: JoinSetup } | { error: string } {
  if (raw === undefined || raw === null) return { setup: NO_JOIN_SETUP };
  if (typeof raw !== "object") return { error: "The joining details could not be read" };
  const r = raw as Record<string, unknown>;
  const list = r.options === undefined ? [] : r.options;
  if (!Array.isArray(list) || !list.every((o) => typeof o === "string")) return { error: "Choices must be a list of words" };
  const options = (list as string[]).map(tidy).filter(Boolean);
  if (options.length > JOIN_OPTIONS_MAX) return { error: `Offer at most ${JOIN_OPTIONS_MAX} choices` };
  if (options.some((o) => o.length > JOIN_OPTION_MAX_LENGTH)) return { error: `Keep each choice under ${JOIN_OPTION_MAX_LENGTH + 1} characters` };
  if (new Set(options.map((o) => o.toLowerCase())).size !== options.length) return { error: "Each choice can be listed once" };
  if (options.length === 1) return { error: "Offer two choices or more, or none" };
  const label = typeof r.optionLabel === "string" && tidy(r.optionLabel) ? tidy(r.optionLabel) : "Option";
  if (label.length > JOIN_LABEL_MAX_LENGTH) return { error: `Keep the choice's name under ${JOIN_LABEL_MAX_LENGTH + 1} characters` };
  const prompt = typeof r.contactPrompt === "string" && tidy(r.contactPrompt) ? tidy(r.contactPrompt) : null;
  if (prompt && prompt.length > JOIN_PROMPT_MAX_LENGTH) return { error: `Keep the question under ${JOIN_PROMPT_MAX_LENGTH + 1} characters` };
  const max = r.maxPerJoiner === undefined ? 1 : r.maxPerJoiner;
  if (typeof max !== "number" || !Number.isInteger(max) || max < 1 || max > JOIN_MAX_PER_JOINER) return { error: `One person can hold 1 to ${JOIN_MAX_PER_JOINER}` };
  return { setup: { options, optionLabel: label, contactPrompt: prompt, maxPerJoiner: max } };
}

/** A stored setup, tolerating rows written before setups existed. */
export function joinSetupFromConfig(config: unknown): JoinSetup {
  const r = parseJoinSetup((config as { join?: unknown } | null)?.join);
  return "setup" in r ? r.setup : NO_JOIN_SETUP;
}

export interface JoinInput { readonly quantity: number; readonly option: string | null; readonly contact: string | null }

/**
 * What one joiner sent, checked against the organizer's setup and the places left. `placesLeft` is
 * null for a goal (no places). Errors are the joiner's sentence; nothing is held when one is given.
 */
export function parseJoinInput(setup: JoinSetup, raw: unknown, placesLeft: number | null): { input: JoinInput } | { error: string } {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const q = r.quantity === undefined ? 1 : r.quantity;
  if (typeof q !== "number" || !Number.isInteger(q) || q < 1) return { error: "How many must be a whole number, 1 or more" };
  if (q > setup.maxPerJoiner) return { error: setup.maxPerJoiner === 1 ? "This order takes one each" : `One person can hold at most ${setup.maxPerJoiner}` };
  if (placesLeft !== null && q > placesLeft) return { error: placesLeft === 1 ? "Only one place is left" : `Only ${placesLeft} places are left` };
  let option: string | null = null;
  if (setup.options.length) {
    const o = typeof r.option === "string" ? tidy(r.option) : "";
    const match = setup.options.find((x) => x.toLowerCase() === o.toLowerCase());
    if (!match) return { error: `Pick a ${setup.optionLabel.toLowerCase()}` };
    option = match;
  }
  let contact: string | null = null;
  if (setup.contactPrompt) {
    const c = typeof r.contact === "string" ? r.contact.trim() : "";
    if (!c) return { error: `Answer "${setup.contactPrompt}"` };
    if (c.length > JOIN_CONTACT_MAX_LENGTH) return { error: `Keep it under ${JOIN_CONTACT_MAX_LENGTH + 1} characters` };
    contact = c;
  }
  return { input: { quantity: q, option, contact } };
}

export interface TrackRecordFacts {
  /** The organizer's ended group orders and goals: filled (collected) or not. */
  readonly filled: number;
  readonly returned: number;
  /** Joiner places in her filled orders that she marked shipped, and of those, confirmed received by the joiner. */
  readonly shipped: number;
  readonly confirmed: number;
  /** Joiner places in her filled orders. */
  readonly places: number;
}

/**
 * The record a stranger reads before trusting an organizer with a hold: only counts from real rows.
 * An order that didn't fill is told as what it proves (every joiner's money went back), and deliveries
 * are counted only once a joiner has confirmed one: "0 of 3" read as "never delivered" when it only
 * meant "not confirmed yet" (fan audit C-5).
 */
export function trackRecordLine(f: TrackRecordFacts): string | null {
  if (f.filled + f.returned === 0) return null;
  const plural = (n: number) => (n === 1 ? "" : "s");
  const orders = f.filled
    ? `${f.filled} group order${plural(f.filled)} filled${f.returned ? `; ${f.returned} didn't, and every joiner's money went back` : ""}`
    : `${f.returned} group order${plural(f.returned)} didn't fill, and every joiner's money went back`;
  const delivered = f.confirmed ? `. Joiners confirmed ${f.confirmed} of ${f.places} deliveries` : "";
  return `${orders}${delivered}.`;
}
