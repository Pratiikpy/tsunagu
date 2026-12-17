import type { RegistrationResponseJSON } from "@simplewebauthn/browser";
import { KIT_PRF_SALT } from "@tsunagu/pocket";

/**
 * A pocket's backup is locked with the passkey's PRF extension (ADR-14), so a passkey without it
 * can sign in but can never open a pocket. Sign-up checks this the moment the passkey is made,
 * before the account exists, instead of letting someone find out at "Open my pocket".
 */
export function passkeyCanLockBackup(response: RegistrationResponseJSON): boolean {
  const prf = (response.clientExtensionResults as { prf?: { enabled?: boolean } } | undefined)?.prf;
  return prf?.enabled === true;
}

/**
 * Some passkey managers (Windows Hello before Chrome 147, for one) support PRF but don't say so
 * when the passkey is made. When creation didn't confirm it, ask the passkey once, locally, for
 * the same PRF output a pocket will need: that is the real test, not the flag.
 */
export async function passkeyReallyLocksBackup(response: RegistrationResponseJSON, rpId: string): Promise<boolean> {
  if (passkeyCanLockBackup(response)) return true;
  const id = Uint8Array.from(atob(response.rawId.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
  const cred = (await navigator.credentials.get({
    publicKey: {
      challenge: crypto.getRandomValues(new Uint8Array(32)), rpId, userVerification: "required",
      allowCredentials: [{ type: "public-key", id }],
      extensions: { prf: { eval: { first: KIT_PRF_SALT } } } as AuthenticationExtensionsClientInputs,
    },
  }).catch(() => null)) as PublicKeyCredential | null;
  const out = (cred?.getClientExtensionResults() as { prf?: { results?: { first?: ArrayBuffer } } } | undefined)?.prf?.results?.first;
  return Boolean(out);
}

/** What sign-up says when the passkey just made can't lock a backup. */
export const NO_BACKUP_LOCK =
  "This passkey can sign in, but it can't lock your pocket's backup the usual way. You can keep the backup key in this browser instead, or try again and save the passkey to Google Password Manager or iCloud Keychain.";

/**
 * Tell the device's passkey manager that a passkey it just made was never kept, so it doesn't
 * linger in its list. Only browsers with the Signal API do this; elsewhere nothing happens.
 */
export async function forgetUnusedPasskey(rpId: string, credentialId: string): Promise<void> {
  const signal = (PublicKeyCredential as unknown as { signalUnknownCredential?: (o: { rpId: string; credentialId: string }) => Promise<void> }).signalUnknownCredential;
  await signal?.call(PublicKeyCredential, { rpId, credentialId }).catch(() => undefined);
}
