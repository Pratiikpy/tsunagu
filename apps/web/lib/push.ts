import "server-only";
import { deliver, vapidSubject, webPushSender, type PushMessage, type Sender } from "@tsunagu/notify";
import { db, log } from "./server";

/** VAPID settings, or null when this deployment has not set up Web Push. */
export function vapid(): { publicKey: string; privateKey: string; subject: string } | null {
  const publicKey = process.env.VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  const subject = vapidSubject({ VAPID_SUBJECT: process.env.VAPID_SUBJECT, RP_ORIGIN: process.env.RP_ORIGIN, DEV_CHAIN: process.env.DEV_CHAIN });
  if (!publicKey || !privateKey || !subject) return null;
  return { publicKey, privateKey, subject };
}

export function sender(): Sender | null {
  const v = vapid();
  if (!v) return null;
  return webPushSender(v);
}

/** Send a message to every browser a person turned notifications on in. */
export async function pushTo(userId: string, message: PushMessage): Promise<number> {
  const send = sender();
  return send ? deliver(db, send, userId, message, (e) => log.error("push_send_failed", { error: String(e) })) : 0;
}
