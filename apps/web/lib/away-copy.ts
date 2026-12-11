/**
 * What happens to money while the creator is away, in one place so every screen says the same.
 * The helper receives every instant sale (lib/charge.ts picks it whenever the phone's pocket is away
 * and the helper is connected); holds stay on the phone, the only pocket with their pledge key (ADR-22).
 */
export const HELPER_RECEIVES = "treats, shop sales, club months, unlocks, chapters, paid bills and app requests";
export const HOLDS_STAY_ON_PHONE = "Group orders, goals and paid questions still wait for your phone: only its key can hold them.";
/** How long an instant payment can wait for her today: its invoice's payable hour (lib/charge.ts DEFAULT_CHARGE_TTL_MS). */
export const INSTANT_WAIT_WORDS = "about an hour";
