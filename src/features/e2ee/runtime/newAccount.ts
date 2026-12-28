/** Encryption for an account that was just created, before the app has opened it. */

import { logger } from "../../../core/logger";
import { refreshKeyPackages } from "./groups";
import { newAccountSession } from "./session";

/**
 * Set up this device for the new account `userId`: its MLS identity and key packages go to the
 * server, so that others can start encrypted conversations with it. Never rejects: a failure is
 * logged, and the app tries again when it opens.
 */
export async function setUpNewAccount(userId: string): Promise<void> {
  try {
    const session = await newAccountSession(userId);
    if (session) await refreshKeyPackages(session);
  } catch (err) {
    logger.warn("[RIM:e2ee] setting up the new account failed:", err);
  }
}
