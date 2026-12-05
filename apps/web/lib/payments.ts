import "server-only";
import { payments } from "./server";

export { isConnected } from "@tsunagu/payments";
export const activePocket = payments.activePocket;
export const touchPocket = payments.touchPocket;
export const reconcile = payments.reconcile;
export const pocketById = payments.pocketById;

/**
 * Which of the user's pockets is calling: the browser's pocket client tags every request with its
 * role, "main" on the phone or "helper" on an always-on computer.
 */
export function pocketRole(request: Request): "main" | "helper" {
  return request.headers.get("x-pocket-role") === "helper" ? "helper" : "main";
}
