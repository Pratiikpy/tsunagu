/**
 * Failures from outside Tsunagu's own code (the browser, the passkey, the pocket's signer, the hub,
 * the network), each turned into a plain sentence with what to do next. The raw text is never shown
 * to people: an error is either a sentence Tsunagu wrote for them, one of these, or a fallback.
 */

const NO_PASSKEY = "This device doesn't have your Tsunagu passkey. Use the phone or computer you signed up on, or add this one there under Settings → New phone and helper.";

const KNOWN: ReadonlyArray<{ readonly matches: (name: string, message: string) => boolean; readonly say: string }> = [
  // The passkey prompt (WebAuthn), in each browser's words. A browser that can't offer a passkey
  // it doesn't hold says so first; a closed or timed-out prompt comes after.
  { matches: (n, m) => n === "NotSupportedError" || /resident credential|allowCredentials|no available authenticator|no passkeys? (are )?available|not supported at this time/i.test(m), say: NO_PASSKEY },
  { matches: (n, m) => n === "NotAllowedError" || /ERROR_CEREMONY_ABORTED|timed out or was not allowed|not allowed by the user agent/i.test(m),
    say: "The passkey prompt was closed or timed out, so nothing changed. Try again, or use the phone or computer you signed up on if this one doesn't have your passkey." },
  // InvalidStateError is also what the browser throws for a picture it can't decode, so the name
  // alone says nothing: only the passkey's own words (SimpleWebAuthn's, or the browser's) count.
  { matches: (_n, m) => /previously registered|already registered|credentials? already/i.test(m), say: "This device already has a Tsunagu passkey. Sign in with it instead." },
  { matches: (n, m) => n === "SecurityError" || /relying party|\brp ?id\b|effective domain/i.test(m),
    say: "Passkeys work only on Tsunagu's own address. Open Tsunagu directly in your browser, not inside another app, and try again." },
  // The person's own wallet couldn't cover the pocket it is filling (the funding transaction is built
  // from the wallet's coins first): nothing moved, and it's theirs to top up or fill less.
  { matches: (_n, m) => /unsigned funding tx.*capacity not enough/i.test(m),
    say: "Your wallet doesn't hold enough CKB to fill this pocket. Nothing was taken. Add CKB to your wallet, or choose a smaller amount." },
  // The hub couldn't add its side of a new pocket (short of coins, or a funding race, ADR-27):
  // nothing of the person's moved, and it clears once the hub is topped up or the coin frees.
  { matches: (_n, m) => /capacity not enough|TxAbort|AbortFunding|Funding failed/i.test(m),
    say: "Tsunagu couldn't open your pocket just now because its side of the network is busy. Nothing was taken from your wallet; please try again in a few minutes." },
  // The pocket's signer refused a step of a payment that didn't match what it authorized.
  { matches: (_n, m) => /\btlcs?\b|commitment|authori[sz]ed|musig|nonce/i.test(m),
    say: "Your pocket stopped this payment because a step didn't match what you approved. Reload the page and try again; your pocket shows exactly what it holds." },
  // The browser couldn't reach Tsunagu.
  { matches: (n, m) => (n === "TypeError" && /fetch|network|load failed/i.test(m)) || /NetworkError|Failed to fetch|ERR_INTERNET_DISCONNECTED/i.test(m),
    say: "Tsunagu couldn't be reached. Check your connection and try again." },
  { matches: (n, m) => n === "AbortError" || n === "TimeoutError" || /timed? ?out/i.test(m), say: "That took too long to answer. Nothing changed; please try again." },
  // Tsunagu was reached but the payment network behind it wasn't (fan audit F-25): say which part failed.
  { matches: (_n, m) => /hub unreachable|Bad Gateway|\b502\b|\b503\b/i.test(m),
    say: "Tsunagu couldn't reach the payment network just now. Nothing was taken; please try again in a minute." },
];

/** The plain sentence for a known outside failure (by the error's name and message), or null. */
export function explainOutsideError(name: string, message: string): string | null {
  return KNOWN.find((k) => k.matches(name, message))?.say ?? null;
}
