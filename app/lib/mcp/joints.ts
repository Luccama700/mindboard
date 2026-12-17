import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createServiceClient } from "@/utils/supabase/service";
import { isUuid } from "@/app/lib/urc/preview";
import { zonedDateKey, zonedIso } from "@/app/lib/snapshots/zoned-time";
import { userTimeZone } from "./config";
import { dayStartMs, dayWindow, round2, shiftKey, todayIn } from "./day-window";
import type { Result } from "./validate";

// Joint usage log for the "Joints Today" widget (migration 0068).
//
// FENCED DIRECT WRITES. log_joint and remove_joint write in one call, with no
// propose -> confirm_action round trip, because the widget makes exactly one
// tool call per tap. That is the same structural exception as
// capture_to_brain and mindspace_ingest_sessions, and it is safe here for the
// same reasons:
//   - the only table they can touch is joint_logs, and only the caller's rows
//     (every statement filters user_id = the authenticated caller);
//   - the write is the user's own low-stakes self-report, bounded (grams in
//     (0, 5], a timestamp no later than now and no older than 400 days);
//   - nothing is ever hard-deleted: remove_joint stamps removed_at, so a
//     mis-tap undo is itself undoable (log again) and the row survives.
// Nothing here is financial, destructive, a setting, or paid generation, so
// none of it belongs on the requiresAppApproval side (app/lib/mcp/approval.ts).
//
// Private, health-adjacent data: no other tool, snapshot or prompt reads this
// table.

export const JOINT_MAX_GRAMS = 5;
export const JOINT_DAYS_MAX = 400;
export const JOINT_DAYS_DEFAULT = 30;
// The widget's three buttons. Other sizes are accepted and show up in by_size
// as well; these three are always present so the widget can render 0.
export const JOINT_STANDARD_SIZES = [0.5, 1, 1.5] as const;
// A logged time may sit slightly ahead of the server clock (phone clock skew).
const FUTURE_SKEW_MS = 5 * 60_000;
// PostgREST pages at 1000 rows; 400 days of a heavy log can exceed that.
const PAGE = 1000;
const MAX_PAGES = 20;

export type JointToday = { date: string; count: number; grams: number };

export type JointTodayDetail = JointToday & {
  last_at: string | null;
  by_size: Record<string, number>;
};

type JointRow = { id: string; grams: number | string; logged_at: string };

// ---------- validation (pure) ----------

export function validateGrams(raw: unknown): Result<number> {
  const grams = typeof raw === "number" ? raw : Number.NaN;
  if (!Number.isFinite(grams) || grams <= 0 || grams > JOINT_MAX_GRAMS) {
    return { ok: false, error: `grams must be a number above 0 and at most ${JOINT_MAX_GRAMS}` };
  }
  const rounded = round2(grams);
  if (rounded <= 0) return { ok: false, error: "grams rounds to 0 at 2 decimals" };
  return { ok: true, value: rounded };
}

/** An optional ISO timestamp: not in the future, not older than 400 days. Returns ms. */
export function validateAt(raw: unknown, nowMs: number): Result<number> {
  if (raw === undefined || raw === null) return { ok: true, value: nowMs };
  if (typeof raw !== "string" || raw.length > 64) {
    return { ok: false, error: "at must be an ISO 8601 timestamp" };
  }
  // A bare date or a time without an offset would be read in the SERVER's
  // zone, which is exactly the bug class this repo guards against.
  if (!/T\d{2}:\d{2}/.test(raw) || !/(Z|[+-]\d{2}:?\d{2})$/i.test(raw)) {
    return { ok: false, error: "at must be an ISO 8601 timestamp with a Z or ±HH:MM offset" };
  }
  const ms = Date.parse(raw);
  if (!Number.isFinite(ms)) return { ok: false, error: "at is not a valid timestamp" };
  if (ms > nowMs + FUTURE_SKEW_MS) return { ok: false, error: "at is in the future" };
  if (ms < nowMs - JOINT_DAYS_MAX * 86_400_000) {
    return { ok: false, error: `at is more than ${JOINT_DAYS_MAX} days ago` };
  }
  return { ok: true, value: ms };
}

export function validateDays(raw: unknown): Result<number> {
  if (raw === undefined || raw === null) return { ok: true, value: JOINT_DAYS_DEFAULT };
  if (typeof raw !== "number" || !Number.isInteger(raw) || raw < 1 || raw > JOINT_DAYS_MAX) {
    return { ok: false, error: `days must be a whole number from 1 to ${JOINT_DAYS_MAX}` };
  }
  return { ok: true, value: raw };
}

// ---------- shaping (pure) ----------

const sizeKey = (grams: number) => String(round2(grams));

/** Today's detail from today's live rows (any order). */
export function summarizeToday(
  rows: { grams: number; loggedAtMs: number }[],
  date: string,
  timeZone: string | null,
): JointTodayDetail {
  const by_size: Record<string, number> = {};
  for (const size of JOINT_STANDARD_SIZES) by_size[sizeKey(size)] = 0;
  let grams = 0;
  let last = -Infinity;
  for (const row of rows) {
    grams += row.grams;
    by_size[sizeKey(row.grams)] = (by_size[sizeKey(row.grams)] ?? 0) + 1;
    if (row.loggedAtMs > last) last = row.loggedAtMs;
  }
  return {
    date,
    count: rows.length,
    grams: round2(grams),
    last_at: rows.length > 0 ? zonedIso(last, timeZone) : null,
    by_size,
  };
}

/** One entry per local day in `keys` (oldest first), zero days included. */
export function bucketDays(
  rows: { grams: number; loggedAtMs: number }[],
  keys: string[],
  timeZone: string | null,
): { date: string; count: number; grams: number }[] {
  const byDay = new Map<string, { count: number; grams: number }>();
  for (const key of keys) byDay.set(key, { count: 0, grams: 0 });
  for (const row of rows) {
    const bucket = byDay.get(zonedDateKey(row.loggedAtMs, timeZone));
    if (!bucket) continue;
    bucket.count += 1;
    bucket.grams += row.grams;
  }
  return keys.map((date) => {
    const b = byDay.get(date)!;
    return { date, count: b.count, grams: round2(b.grams) };
  });
}

// ---------- data (service client, always filtered by the caller) ----------

function toPoint(row: { grams: number | string; logged_at: string }) {
  return { grams: Number(row.grams), loggedAtMs: Date.parse(row.logged_at) };
}

async function liveRowsBetween(
  supabase: SupabaseClient,
  userId: string,
  startMs: number,
  endMs: number,
): Promise<JointRow[]> {
  const out: JointRow[] = [];
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const { data, error } = await supabase
      .from("joint_logs")
      .select("id, grams, logged_at")
      .eq("user_id", userId)
      .is("removed_at", null)
      .gte("logged_at", new Date(startMs).toISOString())
      .lt("logged_at", new Date(endMs).toISOString())
      .order("logged_at", { ascending: true })
      .order("id", { ascending: true })
      .range(page * PAGE, page * PAGE + PAGE - 1);
    if (error) throw new Error(error.message);
    const rows = (data ?? []) as JointRow[];
    out.push(...rows);
    if (rows.length < PAGE) break;
  }
  return out;
}

async function todayDetail(
  supabase: SupabaseClient,
  userId: string,
  timeZone: string | null,
  nowMs: number,
): Promise<JointTodayDetail> {
  const today = todayIn(timeZone, nowMs);
  const rows = await liveRowsBetween(
    supabase,
    userId,
    dayStartMs(today, timeZone),
    dayStartMs(shiftKey(today, 1), timeZone),
  );
  return summarizeToday(rows.map(toPoint), today, timeZone);
}

const brief = (t: JointTodayDetail): JointToday => ({ date: t.date, count: t.count, grams: t.grams });

export async function logJointFor(
  supabase: SupabaseClient,
  userId: string,
  raw: { grams?: unknown; at?: unknown },
  nowMs: number = Date.now(),
): Promise<Result<{ id: string; grams: number; at: string; today: JointToday }>> {
  const grams = validateGrams(raw.grams);
  if (!grams.ok) return grams;
  const at = validateAt(raw.at, nowMs);
  if (!at.ok) return at;

  const timeZone = await userTimeZone(supabase, userId);
  const { data, error } = await supabase
    .from("joint_logs")
    .insert({ user_id: userId, grams: grams.value, logged_at: new Date(at.value).toISOString() })
    .select("id, grams, logged_at")
    .single();
  if (error || !data) return { ok: false, error: error?.message ?? "could not log the joint" };
  const row = data as JointRow;

  const today = await todayDetail(supabase, userId, timeZone, nowMs);
  return {
    ok: true,
    value: {
      id: row.id,
      grams: Number(row.grams),
      at: zonedIso(Date.parse(row.logged_at), timeZone),
      today: brief(today),
    },
  };
}

export async function removeJointFor(
  supabase: SupabaseClient,
  userId: string,
  raw: { id?: unknown; grams?: unknown },
  nowMs: number = Date.now(),
): Promise<
  Result<{ removed: { id: string; grams: number; at: string } | null; today: JointToday }>
> {
  const timeZone = await userTimeZone(supabase, userId);

  let targetId: string | null = null;
  if (raw.id !== undefined && raw.id !== null) {
    if (!isUuid(raw.id)) return { ok: false, error: "id must be a joint entry id (uuid)" };
    targetId = raw.id;
  } else {
    // No id: today's latest live entry, of the given size when one is given.
    let size: number | null = null;
    if (raw.grams !== undefined && raw.grams !== null) {
      const g = validateGrams(raw.grams);
      if (!g.ok) return g;
      size = g.value;
    }
    const today = todayIn(timeZone, nowMs);
    let query = supabase
      .from("joint_logs")
      .select("id")
      .eq("user_id", userId)
      .is("removed_at", null)
      .gte("logged_at", new Date(dayStartMs(today, timeZone)).toISOString())
      .lt("logged_at", new Date(dayStartMs(shiftKey(today, 1), timeZone)).toISOString());
    if (size !== null) query = query.eq("grams", size);
    const { data, error } = await query
      .order("logged_at", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) return { ok: false, error: error.message };
    targetId = (data as { id: string } | null)?.id ?? null;
    if (targetId === null) {
      // Nothing to undo is not an error for a minus tap at zero.
      const t = await todayDetail(supabase, userId, timeZone, nowMs);
      return { ok: true, value: { removed: null, today: brief(t) } };
    }
  }

  const { data, error } = await supabase
    .from("joint_logs")
    .update({ removed_at: new Date(nowMs).toISOString() })
    .eq("id", targetId)
    .eq("user_id", userId)
    .is("removed_at", null)
    .select("id, grams, logged_at");
  if (error) return { ok: false, error: error.message };
  const row = ((data ?? []) as JointRow[])[0];
  if (!row) return { ok: false, error: "no live joint entry with that id" };

  const t = await todayDetail(supabase, userId, timeZone, nowMs);
  return {
    ok: true,
    value: {
      removed: {
        id: row.id,
        grams: Number(row.grams),
        at: zonedIso(Date.parse(row.logged_at), timeZone),
      },
      today: brief(t),
    },
  };
}

export async function listJointsFor(
  supabase: SupabaseClient,
  userId: string,
  raw: { days?: unknown },
  nowMs: number = Date.now(),
): Promise<
  Result<{ today: JointTodayDetail; days: { date: string; count: number; grams: number }[] }>
> {
  const days = validateDays(raw.days);
  if (!days.ok) return days;
  const timeZone = await userTimeZone(supabase, userId);
  const window = dayWindow(days.value, timeZone, nowMs);
  const rows = (await liveRowsBetween(supabase, userId, window.startMs, window.endMs)).map(toPoint);
  const todayStart = dayStartMs(window.today, timeZone);
  const todayRows = rows.filter((r) => r.loggedAtMs >= todayStart);
  return {
    ok: true,
    value: {
      today: summarizeToday(todayRows, window.today, timeZone),
      days: bucketDays(rows, window.keys, timeZone),
    },
  };
}

// MCP entry points: the route hands in the authenticated caller's id.
export const logJoint = (userId: string, raw: { grams?: unknown; at?: unknown }) =>
  logJointFor(createServiceClient(), userId, raw);
export const removeJoint = (userId: string, raw: { id?: unknown; grams?: unknown }) =>
  removeJointFor(createServiceClient(), userId, raw);
export const listJoints = (userId: string, raw: { days?: unknown }) =>
  listJointsFor(createServiceClient(), userId, raw);
