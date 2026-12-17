import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createServiceClient } from "@/utils/supabase/service";
import { userTimeZone } from "./config";
import { isDateKey, shiftKey, todayIn } from "./day-window";
import type { Result } from "./validate";

// set_daily_log: the one-call twin of log_daily (which proposes and waits for
// confirm_action). Same table, same row, same constraints: daily_logs, one row
// per user per local day, unique (user_id, log_date) from 0013.
//
// FENCED DIRECT WRITE, for the widget's one-tap check-in. It can only ever
// write mood / energy / sleep_hours on the CALLER's own row for one day, which
// is exactly what log_daily may already self-confirm today (log_daily is not
// on the requiresAppApproval side either), so going direct adds no new power.
//
// It overwrites that day's mood and energy. sleepHours has three states:
// omitted keeps whatever is stored (an Apple Health shortcut may have written
// it), null clears it, a number sets it. The free-text note is never touched.

export const DAILY_LOG_BACKFILL_DAYS = 365;

export type SetDailyLogInput = {
  mood: number;
  energy: number;
  sleepHours?: number | null;
  date: string | null;
};

function score(raw: unknown, name: string): Result<number> {
  if (typeof raw !== "number" || !Number.isInteger(raw) || raw < 1 || raw > 5) {
    return { ok: false, error: `${name} must be a whole number from 1 to 5` };
  }
  return { ok: true, value: raw };
}

export function validateSetDailyLog(raw: Record<string, unknown>): Result<SetDailyLogInput> {
  const mood = score(raw.mood, "mood");
  if (!mood.ok) return mood;
  const energy = score(raw.energy, "energy");
  if (!energy.ok) return energy;

  const value: SetDailyLogInput = { mood: mood.value, energy: energy.value, date: null };
  if (raw.sleepHours === null) value.sleepHours = null;
  else if (raw.sleepHours !== undefined) {
    const s = raw.sleepHours;
    if (typeof s !== "number" || !Number.isFinite(s) || s < 0 || s > 24) {
      return { ok: false, error: "sleepHours must be 0-24" };
    }
    value.sleepHours = Math.round(s * 10) / 10;
  }

  if (raw.date !== undefined && raw.date !== null) {
    if (!isDateKey(raw.date)) return { ok: false, error: "date must be YYYY-MM-DD" };
    value.date = raw.date;
  }
  return { ok: true, value };
}

export async function setDailyLogFor(
  supabase: SupabaseClient,
  userId: string,
  raw: Record<string, unknown>,
  nowMs: number = Date.now(),
): Promise<
  Result<{ date: string; mood: number; energy: number; sleepHours: number | null }>
> {
  const parsed = validateSetDailyLog(raw ?? {});
  if (!parsed.ok) return parsed;
  const v = parsed.value;

  const today = todayIn(await userTimeZone(supabase, userId), nowMs);
  const date = v.date ?? today;
  if (date > today) return { ok: false, error: "date is in the future" };
  if (date < shiftKey(today, -DAILY_LOG_BACKFILL_DAYS)) {
    return { ok: false, error: `date is more than ${DAILY_LOG_BACKFILL_DAYS} days ago` };
  }

  const { data, error } = await supabase
    .from("daily_logs")
    .upsert(
      {
        user_id: userId,
        log_date: date,
        mood: v.mood,
        energy: v.energy,
        // Absent from the payload = left as stored on conflict (PostgREST's
        // merge updates only the columns it is sent).
        ...(v.sleepHours !== undefined ? { sleep_hours: v.sleepHours } : {}),
        updated_at: new Date(nowMs).toISOString(),
      },
      { onConflict: "user_id,log_date" },
    )
    .select("log_date, mood, energy, sleep_hours")
    .single();
  if (error || !data) return { ok: false, error: error?.message ?? "could not save the check-in" };
  const row = data as {
    log_date: string;
    mood: number;
    energy: number;
    sleep_hours: number | string | null;
  };
  return {
    ok: true,
    value: {
      date: row.log_date,
      mood: row.mood,
      energy: row.energy,
      sleepHours: row.sleep_hours === null ? null : Number(row.sleep_hours),
    },
  };
}

export const setDailyLog = (userId: string, raw: Record<string, unknown>) =>
  setDailyLogFor(createServiceClient(), userId, raw);
