import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createServiceClient } from "@/utils/supabase/service";
import { readVaultCredentials, revalidateVaultTree } from "@/app/lib/brain/vault";
import { userTimeZone } from "./config";
import { runCapture, type CaptureOutcome } from "./capture";
import type { Result } from "./validate";
import { steadyZone } from "@/app/lib/v2/view/zone";

// capture_to_brain executes directly instead of propose → confirm: it can only
// create new files under Inbox/ in the user's vault repo (never update or
// delete, never touch Mindboard tables), and the vault's review-and-file flow
// is itself the confirmation step. Credentials come from the same
// vault_settings read /brain uses — never from env.

export async function captureToBrainFor(
  supabase: SupabaseClient,
  userId: string,
  raw: unknown,
  /**
   * A thought from the board, which may be sent twice: named by when it was
   * first put down, so both tries have one name. The board reads that name back
   * as a time, so it is stamped on the clock the board counts in.
   */
  putDownAt?: Date,
): Promise<Result<CaptureOutcome>> {
  const credentials = await readVaultCredentials(supabase, userId);
  const zone = await userTimeZone(supabase, userId);
  const result =
    putDownAt === undefined
      ? await runCapture(credentials, raw, new Date(), zone)
      : await runCapture(credentials, raw, putDownAt, steadyZone(zone ?? "UTC"), fetch, true);
  if (result.ok) revalidateVaultTree(userId);
  return result;
}

export async function captureToBrain(
  userId: string,
  raw: unknown,
): Promise<Result<CaptureOutcome>> {
  return captureToBrainFor(createServiceClient(), userId, raw);
}
