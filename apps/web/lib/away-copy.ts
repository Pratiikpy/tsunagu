/**
 * What happens to money while the creator is away, in one place so every screen says the same.
 * The helper receives every instant sale (lib/charge.ts picks it whenever the phone's pocket is away
 * and the helper is connected); holds stay on the phone, the only pocket with their pledge key (ADR-22).
 */
export const HELPER_RECEIVES = "treats, shop sales, club months, unlocks, chapters, paid bills and app requests";
export const HOLDS_STAY_ON_PHONE = "Group orders, goals and paid questions still wait for your phone: only its key can hold them.";
/**
 * How long a payment waits for her while Tsunagu is closed, as measured on the dev hub (11 Dec): a
 * sale wakes her pocket's hosted runtime (ADR-157), the hub hands the payment to it, and it then
 * waits until the payer's own lock time runs out, a day or more (1 day 18 h for a treat), not the
 * hour its invoice was payable for. Each payment's exact time is the hub's, shown on Money.
 */
export const INSTANT_WAIT_WORDS = "a day or more";
