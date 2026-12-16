import type { RegistrationResponseJSON } from "@simplewebauthn/browser";

/**
 * A pocket's backup is locked with the passkey's PRF extension (ADR-14), so a passkey without it
 * can sign in but can never open a pocket. Sign-up checks this the moment the passkey is made,
 * before the account exists, instead of letting someone find out at "Open my pocket".
 */
export function passkeyCanLockBackup(response: RegistrationResponseJSON): boolean {
  const prf = (response.clientExtensionResults as { prf?: { enabled?: boolean } } | undefined)?.prf;
  return prf?.enabled === true;
}

/** What sign-up says when the passkey just made can't lock a backup. */
export const NO_BACKUP_LOCK =
  "This passkey can't lock a pocket's backup, so it can sign in but can't hold money. Try again and save it to Google Password Manager or iCloud Keychain, or pick “Use a phone or tablet” and scan the code with your phone.";

/**
 * Tell the device's passkey manager that a passkey it just made was never kept, so it doesn't
 * linger in its list. Only browsers with the Signal API do this; elsewhere nothing happens.
 */
export async function forgetUnusedPasskey(rpId: string, credentialId: string): Promise<void> {
  const signal = (PublicKeyCredential as unknown as { signalUnknownCredential?: (o: { rpId: string; credentialId: string }) => Promise<void> }).signalUnknownCredential;
  await signal?.call(PublicKeyCredential, { rpId, credentialId }).catch(() => undefined);
}
