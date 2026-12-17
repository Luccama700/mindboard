import "server-only";
import { createHash, randomBytes } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { isUuid } from "@/app/lib/urc/preview";
import { userTimeZone } from "@/app/lib/mcp/config";
import type { Result } from "@/app/lib/mcp/validate";
import {
  careToday,
  insertCare,
  isPetCareKind,
  PET,
  PET_CARE_KINDS,
  recentCareRows,
  type CareToday,
  type PetCareKind,
} from "./care";

// Share links for Taiga's care log: /share/taiga/<token>, for a roommate who
// has no Mindboard account. INTERNET-FACING once deployed: no login, the token
// is the only access. So the whole surface is kept as small as it can be:
//
//   - A token is 32 random bytes (base64url, prefixed "tgs_"). Only its
//     SHA-256 hex is stored (pet_share_tokens.token_hash, unique); the
//     plaintext is shown to the owner once, at creation.
//   - It resolves to exactly one (user, pet) pair, and the only table this
//     module touches on its behalf is pet_care_log, filtered by that user and
//     that pet. It is not an MCP credential (no "mbp_" prefix, not an OAuth
//     token), not a worker or URC credential, and no other route reads it.
//   - Revoked = refused, the same answer as unknown (a 404 on the page).
//   - Writes are rate limited per link, from the database, so the limit
//     holds across serverless instances.
//   - The page shows no personal data: no owner name, not even the link's own
//     label, only "you" or "someone" beside each time.
//
// The owner side (create / list / revoke) lives at the bottom and runs only
// behind a signed-in session, with that session's user id.

export const SHARE_TOKEN_PREFIX = "tgs_";
export const SHARE_LABEL_MAX = 40;
export const MAX_ACTIVE_LINKS = 5;
// Per link: a burst cap and a daily cap. A double tap of the same kind inside
// DEDUPE_MS is folded into the first one instead of logged twice.
export const RATE_BURST = { max: 10, windowMs: 10 * 60_000 };
export const RATE_DAY = { max: 60, windowMs: 24 * 60 * 60_000 };
export const DEDUPE_MS = 60_000;

export type ShareLink = { id: string; user_id: string; pet: string; label: string };

export function generateShareToken(): string {
  return `${SHARE_TOKEN_PREFIX}${randomBytes(32).toString("base64url")}`;
}

export function hashShareToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

// 32 bytes base64url = 43 chars. Anything else is refused before any query.
export function looksLikeShareToken(token: unknown): token is string {
  return (
    typeof token === "string" &&
    token.length === SHARE_TOKEN_PREFIX.length + 43 &&
    token.startsWith(SHARE_TOKEN_PREFIX) &&
    /^[A-Za-z0-9_-]+$/.test(token.slice(SHARE_TOKEN_PREFIX.length))
  );
}

/** The live link a presented token names, or null (unknown, malformed or revoked). */
export async function resolveShareToken(
  supabase: SupabaseClient,
  token: unknown,
): Promise<ShareLink | null> {
  if (!looksLikeShareToken(token)) return null;
  // The identity lookup: there is no user id yet, the hash IS the key.
  // SHA-256 preimage resistance makes a constant-time compare unnecessary.
  const { data, error } = await supabase
    .from("pet_share_tokens")
    .select("id, user_id, pet, label, revoked_at")
    .eq("token_hash", hashShareToken(token))
    .maybeSingle();
  if (error || !data) return null;
  const row = data as ShareLink & { revoked_at: string | null };
  if (row.revoked_at !== null || row.pet !== PET) return null;
  return { id: row.id, user_id: row.user_id, pet: row.pet, label: row.label };
}

export type SharePageState = {
  today: CareToday;
  kinds: readonly PetCareKind[];
};

/** What the share page shows. `by` is only ever "you" (this link) or "someone". */
export async function sharePageState(
  supabase: SupabaseClient,
  token: unknown,
  nowMs: number = Date.now(),
): Promise<SharePageState | null> {
  const link = await resolveShareToken(supabase, token);
  if (!link) return null;
  const timeZone = await userTimeZone(supabase, link.user_id);
  const rows = await recentCareRows(supabase, link.user_id, timeZone, nowMs);
  return {
    today: careToday(rows, timeZone, nowMs, (row) =>
      row.share_token_id === link.id ? "you" : "someone",
    ),
    kinds: PET_CARE_KINDS,
  };
}

async function countSince(
  supabase: SupabaseClient,
  link: ShareLink,
  sinceMs: number,
): Promise<number> {
  const { count, error } = await supabase
    .from("pet_care_log")
    .select("id", { count: "exact", head: true })
    .eq("user_id", link.user_id)
    .eq("share_token_id", link.id)
    .gte("created_at", new Date(sinceMs).toISOString());
  if (error) throw new Error(error.message);
  return count ?? 0;
}

export type ShareLogOutcome = "logged" | "duplicate";
export type ShareLogFailure = "gone" | "kind" | "rate" | "failed";
export type ShareLogResult =
  | { ok: true; value: ShareLogOutcome }
  | { ok: false; code: ShareLogFailure; error: string };

const failure = (code: ShareLogFailure, error: string): ShareLogResult => ({
  ok: false,
  code,
  error,
});

/** One tap on the share page. Writes only pet_care_log, only for the link's owner + pet. */
export async function shareLogCare(
  supabase: SupabaseClient,
  token: unknown,
  kind: unknown,
  nowMs: number = Date.now(),
): Promise<ShareLogResult> {
  const link = await resolveShareToken(supabase, token);
  if (!link) return failure("gone", "this link doesn't work any more");
  if (!isPetCareKind(kind)) return failure("kind", "unknown button");

  // A double tap: the same kind from the same link within a minute.
  const { data: recent, error: recentError } = await supabase
    .from("pet_care_log")
    .select("id")
    .eq("user_id", link.user_id)
    .eq("share_token_id", link.id)
    .eq("kind", kind)
    .gte("created_at", new Date(nowMs - DEDUPE_MS).toISOString())
    .limit(1);
  if (recentError) return failure("failed", "could not save that, try again");
  if ((recent ?? []).length > 0) return { ok: true, value: "duplicate" };

  if (
    (await countSince(supabase, link, nowMs - RATE_BURST.windowMs)) >= RATE_BURST.max ||
    (await countSince(supabase, link, nowMs - RATE_DAY.windowMs)) >= RATE_DAY.max
  ) {
    return failure("rate", "too many taps, try again in a few minutes");
  }

  const inserted = await insertCare(supabase, link.user_id, kind, nowMs, {
    label: link.label,
    shareTokenId: link.id,
  });
  if (!inserted.ok) return failure("failed", "could not save that, try again");

  await supabase
    .from("pet_share_tokens")
    .update({ last_used_at: new Date(nowMs).toISOString() })
    .eq("id", link.id)
    .eq("user_id", link.user_id);
  return { ok: true, value: "logged" };
}

// ---------- owner side: behind a signed-in session only ----------

export function validateShareLabel(raw: unknown): Result<string> {
  const label =
    typeof raw === "string"
      ? raw.replace(/[\p{Cc}\p{Cf}]/gu, "").replace(/\s+/g, " ").trim()
      : "";
  if (label.length < 1 || label.length > SHARE_LABEL_MAX) {
    return { ok: false, error: `give the link a name, 1 to ${SHARE_LABEL_MAX} characters` };
  }
  return { ok: true, value: label };
}

export type ShareLinkRow = {
  id: string;
  label: string;
  created_at: string;
  last_used_at: string | null;
  revoked_at: string | null;
};

export async function listShareLinks(
  supabase: SupabaseClient,
  userId: string,
): Promise<ShareLinkRow[]> {
  const { data, error } = await supabase
    .from("pet_share_tokens")
    .select("id, label, created_at, last_used_at, revoked_at")
    .eq("user_id", userId)
    .eq("pet", PET)
    .order("created_at", { ascending: false })
    .limit(50);
  if (error) throw new Error(error.message);
  return (data ?? []) as ShareLinkRow[];
}

/** Mint a link. Returns the plaintext token exactly once. */
export async function createShareLink(
  supabase: SupabaseClient,
  userId: string,
  rawLabel: unknown,
): Promise<Result<{ id: string; token: string; label: string }>> {
  const label = validateShareLabel(rawLabel);
  if (!label.ok) return label;

  const { count, error: countError } = await supabase
    .from("pet_share_tokens")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .is("revoked_at", null);
  if (countError) return { ok: false, error: countError.message };
  if ((count ?? 0) >= MAX_ACTIVE_LINKS) {
    return { ok: false, error: `at most ${MAX_ACTIVE_LINKS} live links; revoke one first` };
  }

  const token = generateShareToken();
  const { data, error } = await supabase
    .from("pet_share_tokens")
    .insert({ user_id: userId, pet: PET, label: label.value, token_hash: hashShareToken(token) })
    .select("id")
    .single();
  if (error || !data) return { ok: false, error: error?.message ?? "could not create the link" };
  return { ok: true, value: { id: (data as { id: string }).id, token, label: label.value } };
}

export async function revokeShareLink(
  supabase: SupabaseClient,
  userId: string,
  id: unknown,
  nowMs: number = Date.now(),
): Promise<Result<{ id: string }>> {
  if (!isUuid(id)) return { ok: false, error: "could not revoke this link" };
  const { data, error } = await supabase
    .from("pet_share_tokens")
    .update({ revoked_at: new Date(nowMs).toISOString() })
    .eq("id", id)
    .eq("user_id", userId)
    .is("revoked_at", null)
    .select("id");
  if (error) return { ok: false, error: error.message };
  if (((data ?? []) as unknown[]).length === 0) {
    return { ok: false, error: "no live link with that id" };
  }
  return { ok: true, value: { id } };
}
