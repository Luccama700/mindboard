// Pure day-window helpers for the widget tools (joints, pet care, the daily
// log and the brief task list). Every "today" and every day bucket is in the
// USER'S zone, never the server's: the process clock is UTC on Vercel, so a
// joint logged at 23:30 in Vancouver must land on that Vancouver date.
//
// A null zone means "no valid zone stored" and falls back to the process
// clock, the same convention as todayKey() / zonedDateKey().

import { zonedDateKey, zonedWallTimeToUtcMs } from "@/app/lib/snapshots/zoned-time";

const DATE_KEY = /^\d{4}-\d{2}-\d{2}$/;

/** True for a real calendar date written YYYY-MM-DD (rejects 2026-02-30). */
export function isDateKey(value: unknown): value is string {
  if (typeof value !== "string" || !DATE_KEY.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return (
    date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d
  );
}

/** The date key `days` after (or before, when negative) `key`. Pure calendar math. */
export function shiftKey(key: string, days: number): string {
  const [y, m, d] = key.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d + days));
  const mm = String(date.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(date.getUTCDate()).padStart(2, "0");
  return `${date.getUTCFullYear()}-${mm}-${dd}`;
}

/** Whole days from `from` to `to` (both date keys); negative when `to` is earlier. */
export function daysBetween(from: string, to: string): number {
  const [fy, fm, fd] = from.split("-").map(Number);
  const [ty, tm, td] = to.split("-").map(Number);
  return Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd)) / 86_400_000);
}

/** The UTC instant (ms) the user's local day `key` starts at. */
export function dayStartMs(key: string, timeZone: string | null): number {
  return zonedWallTimeToUtcMs(key, 0, 0, timeZone);
}

/** Today's date key in the user's zone. */
export function todayIn(timeZone: string | null, nowMs: number = Date.now()): string {
  return zonedDateKey(nowMs, timeZone);
}

/**
 * The `days` local dates ending today, oldest first, plus the UTC bounds of
 * that window: [startMs, endMs) covers exactly those local days.
 */
export function dayWindow(
  days: number,
  timeZone: string | null,
  nowMs: number = Date.now(),
): { today: string; keys: string[]; startMs: number; endMs: number } {
  const today = todayIn(timeZone, nowMs);
  const keys: string[] = [];
  for (let i = days - 1; i >= 0; i -= 1) keys.push(shiftKey(today, -i));
  return {
    today,
    keys,
    startMs: dayStartMs(keys[0], timeZone),
    endMs: dayStartMs(shiftKey(today, 1), timeZone),
  };
}

/** Round grams (and other small sums) to 2 decimals, without float dust. */
export function round2(value: number): number {
  return Math.round(value * 100) / 100;
}
