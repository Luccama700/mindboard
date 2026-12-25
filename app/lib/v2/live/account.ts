import "server-only";

import { createHash } from "node:crypto";

/**
 * An opaque, stable name for the account: what its board is kept under in a
 * browser, and how an open page knows that somebody else has signed in. On its
 * own, so the desk can say whose it is when the Mind could not be read.
 */
export function mindAccount(userId: string): string {
  return createHash("sha256").update(`mindboard:mind:${userId}`).digest("hex").slice(0, 16);
}
