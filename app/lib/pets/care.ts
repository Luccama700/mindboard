import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { zonedDateKey, zonedIso } from "@/app/lib/snapshots/zoned-time";
import { userTimeZone } from "@/app/lib/mcp/config";
import { dayStartMs, daysBetween, dayWindow, todayIn } from "@/app/lib/mcp/day-window";
import type { Result } from "@/app/lib/mcp/validate";

// Taiga's care log (migration 0069): who fed her, let her in, did the litter,
// the water, played with her. Two writers share it, both on the service
// client and both setting user_id themselves:
//   - the owner, through the MCP tool log_pet_care (by = the owner's name);
//   - a roommate, through the public share page /share/taiga/<token>
//     (by = that link's label). See ./share.ts.
//
// Single-call writes, like log_joint: an append-only, bounded, low-stakes log
// of the caller's own pet. Nothing here edits or deletes a row.

export const PET = "taiga";
export const PET_CARE_KINDS = ["fed_am", "fed_pm", "in", "litter", "water", "play"] as const;
export type PetCareKind = (typeof PET_CARE_KINDS)[number];
export const PET_CARE_DAYS_DEFAULT = 7;
export const PET_CARE_DAYS_MAX = 60;
// "Last time of each kind" looks this far back regardless of `days`, so
// "days since litter" is right even when the caller asked for today only.
const LOOKBACK_DAYS = 60;
const FUTURE_SKEW_MS = 5 * 60_000;
const MAX_ROWS = 2000;

export type CareWriter = { label: string; shareTokenId: string | null };

export type CareRow = {
  id: string;
  kind: PetCareKind;
  at: string;
  by_label: string;
  share_token_id: string | null;
};

export type CareLast = { at: string; by: string } | null;

export type CareToday = {
  date: string;
  last: Record<PetCareKind, CareLast>;
  done: PetCareKind[];
  days_since: { litter: number | null; water: number | null };
};

export function isPetCareKind(value: unknown): value is PetCareKind {
  return typeof value === "string" && (PET_CARE_KINDS as readonly string[]).includes(value);
}

export function validateCareAt(raw: unknown, nowMs: number): Result<number> {
  if (raw === undefined || raw === null) return { ok: true, value: nowMs };
  if (
    typeof raw !== "string" ||
    raw.length > 64 ||
    !/T\d{2}:\d{2}/.test(raw) ||
    !/(Z|[+-]\d{2}:?\d{2})$/i.test(raw)
  ) {
    return { ok: false, error: "at must be an ISO 8601 timestamp with a Z or ±HH:MM offset" };
  }
  const ms = Date.parse(raw);
  if (!Number.isFinite(ms)) return { ok: false, error: "at is not a valid timestamp" };
  if (ms > nowMs + FUTURE_SKEW_MS) return { ok: false, error: "at is in the future" };
  if (ms < nowMs - LOOKBACK_DAYS * 86_400_000) {
    return { ok: false, error: `at is more than ${LOOKBACK_DAYS} days ago` };
  }
  return { ok: true, value: ms };
}

export function validateCareDays(raw: unknown): Result<number> {
  if (raw === undefined || raw === null) return { ok: true, value: PET_CARE_DAYS_DEFAULT };
  if (typeof raw !== "number" || !Number.isInteger(raw) || raw < 1 || raw > PET_CARE_DAYS_MAX) {
    return { ok: false, error: `days must be a whole number from 1 to ${PET_CARE_DAYS_MAX}` };
  }
  return { ok: true, value: raw };
}

// ---------- shaping (pure) ----------

/**
 * Today's state from rows newest-first. `by` is rendered by `byOf`, so the
 * share page can show "you" / "someone" instead of a name.
 */
export function careToday(
  rows: CareRow[],
  timeZone: string | null,
  nowMs: number,
  byOf: (row: CareRow) => string = (row) => row.by_label,
): CareToday {
  const today = todayIn(timeZone, nowMs);
  const last = Object.fromEntries(PET_CARE_KINDS.map((k) => [k, null])) as Record<
    PetCareKind,
    CareLast
  >;
  const done = new Set<PetCareKind>();
  for (const row of rows) {
    const ms = Date.parse(row.at);
    if (last[row.kind] === null) last[row.kind] = { at: zonedIso(ms, timeZone), by: byOf(row) };
    if (zonedDateKey(ms, timeZone) === today) done.add(row.kind);
  }
  const since = (kind: PetCareKind) => {
    const l = last[kind];
    return l === null ? null : daysBetween(zonedDateKey(Date.parse(l.at), timeZone), today);
  };
  return {
    date: today,
    last,
    done: PET_CARE_KINDS.filter((k) => done.has(k)),
    days_since: { litter: since("litter"), water: since("water") },
  };
}

/** One entry per local day in `keys` (oldest first), with the kinds done that day. */
export function careDays(
  rows: CareRow[],
  keys: string[],
  timeZone: string | null,
): { date: string; kinds: PetCareKind[] }[] {
  const byDay = new Map<string, Set<PetCareKind>>();
  for (const key of keys) byDay.set(key, new Set());
  for (const row of rows) {
    byDay.get(zonedDateKey(Date.parse(row.at), timeZone))?.add(row.kind);
  }
  return keys.map((date) => ({
    date,
    kinds: PET_CARE_KINDS.filter((k) => byDay.get(date)!.has(k)),
  }));
}

// ---------- data (service client; every statement names the owner) ----------

/** The owner's recent rows for the pet, newest first, within the lookback. */
export async function recentCareRows(
  supabase: SupabaseClient,
  userId: string,
  timeZone: string | null,
  nowMs: number,
): Promise<CareRow[]> {
  const window = dayWindow(LOOKBACK_DAYS, timeZone, nowMs);
  const { data, error } = await supabase
    .from("pet_care_log")
    .select("id, kind, at, by_label, share_token_id")
    .eq("user_id", userId)
    .eq("pet", PET)
    .gte("at", new Date(window.startMs).toISOString())
    .lt("at", new Date(window.endMs).toISOString())
    .order("at", { ascending: false })
    .limit(MAX_ROWS);
  if (error) throw new Error(error.message);
  return (data ?? []) as CareRow[];
}

export async function insertCare(
  supabase: SupabaseClient,
  userId: string,
  kind: PetCareKind,
  atMs: number,
  writer: CareWriter,
): Promise<Result<CareRow>> {
  const { data, error } = await supabase
    .from("pet_care_log")
    .insert({
      user_id: userId,
      pet: PET,
      kind,
      at: new Date(atMs).toISOString(),
      by_label: writer.label,
      share_token_id: writer.shareTokenId,
    })
    .select("id, kind, at, by_label, share_token_id")
    .single();
  if (error || !data) return { ok: false, error: error?.message ?? "could not log it" };
  return { ok: true, value: data as CareRow };
}

// The owner's short label for `by`: the first word of their Google profile
// name, else "owner". Never an email.
export async function ownerLabel(supabase: SupabaseClient, userId: string): Promise<string> {
  try {
    const { data } = await supabase.auth.admin.getUserById(userId);
    const meta = (data?.user?.user_metadata ?? {}) as Record<string, unknown>;
    const name = [meta.given_name, meta.full_name, meta.name].find(
      (v): v is string => typeof v === "string" && v.trim().length > 0,
    );
    const first = name?.trim().split(/\s+/)[0]?.replace(/[^\p{L}\p{N}' -]/gu, "").slice(0, 40);
    return first && first.length > 0 ? first : "owner";
  } catch {
    return "owner";
  }
}

// ---------- the MCP tools (owner side) ----------

export async function logPetCareFor(
  supabase: SupabaseClient,
  userId: string,
  raw: { kind?: unknown; at?: unknown },
  nowMs: number = Date.now(),
): Promise<Result<{ id: string; kind: PetCareKind; at: string; by: string; today: CareToday }>> {
  if (!isPetCareKind(raw.kind)) {
    return { ok: false, error: `kind must be one of ${PET_CARE_KINDS.join(", ")}` };
  }
  const at = validateCareAt(raw.at, nowMs);
  if (!at.ok) return at;
  const timeZone = await userTimeZone(supabase, userId);
  const label = await ownerLabel(supabase, userId);
  const inserted = await insertCare(supabase, userId, raw.kind, at.value, {
    label,
    shareTokenId: null,
  });
  if (!inserted.ok) return inserted;
  const rows = await recentCareRows(supabase, userId, timeZone, nowMs);
  return {
    ok: true,
    value: {
      id: inserted.value.id,
      kind: inserted.value.kind,
      at: zonedIso(Date.parse(inserted.value.at), timeZone),
      by: inserted.value.by_label,
      today: careToday(rows, timeZone, nowMs),
    },
  };
}

export async function listPetCareFor(
  supabase: SupabaseClient,
  userId: string,
  raw: { days?: unknown },
  nowMs: number = Date.now(),
): Promise<Result<{ pet: string; today: CareToday; days: { date: string; kinds: PetCareKind[] }[] }>> {
  const days = validateCareDays(raw.days);
  if (!days.ok) return days;
  const timeZone = await userTimeZone(supabase, userId);
  const rows = await recentCareRows(supabase, userId, timeZone, nowMs);
  const window = dayWindow(days.value, timeZone, nowMs);
  const inWindow = rows.filter((r) => Date.parse(r.at) >= dayStartMs(window.keys[0], timeZone));
  return {
    ok: true,
    value: {
      pet: PET,
      today: careToday(rows, timeZone, nowMs),
      days: careDays(inWindow, window.keys, timeZone),
    },
  };
}
