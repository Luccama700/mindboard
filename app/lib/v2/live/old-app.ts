// What the desk still shows of the old app on a live account: today's routines
// and how many writes wait for a tap on /approvals.
//
// THE CLIENT IS THE SIGNED IN PERSON'S OWN, the cookie session's, handed in by
// whoever loaded the desk, never the service client. Row level security
// decides what it can read, and every query names the account as well.
//
// READS ONLY, AND IT NEVER THROWS. A part that cannot be read is null and leaves
// one plain sentence in `notes`, so the rest of the desk still shows. The
// sentence never holds a value or the database's own words.

import type { SupabaseClient } from "@supabase/supabase-js";

import type { DateKey } from "../types";
import { shiftDateKey } from "../plan/day";
import type { DeskScreenData } from "../view/desk-data";
import {
  ROUTINE_REACH_DAYS,
  buildRoutines,
  type RoutineRule,
  type RoutineSlot,
  type RoutineTick,
  type RoutinesScreenData,
} from "../view/routines";
import type { Clocks } from "../view/zone";

export const OLD_APP_NOTES = {
  routines: "Your routines could not be read just now. They are in the old Mindboard.",
  approvals: "What waits for your approval could not be read just now. Open Approvals to see it.",
} as const;

type GroupRow = { name: string; color: string };
type RuleRow = Omit<RoutineRule, "tag"> & { groups: GroupRow | GroupRow[] | null };

async function readRoutines(
  client: SupabaseClient,
  userId: string,
  date: DateKey,
  clocks: Clocks | undefined,
): Promise<RoutinesScreenData> {
  // Late in the evening on the account's clock can be this day on the desk's.
  const from = shiftDateKey(date, -ROUTINE_REACH_DAYS);
  const to = shiftDateKey(date, ROUTINE_REACH_DAYS);
  const [rules, done, slots] = await Promise.all([
    client
      .from("recurring_tasks")
      .select(
        "id, title, frequency, weekdays, day_of_month, interval_days, start_date, due_time, duration_min, groups(name, color)",
      )
      .eq("user_id", userId)
      .eq("archived", false)
      .order("created_at", { ascending: true }),
    client
      .from("recurring_task_completions")
      .select("rule_id, occurred_on")
      .eq("user_id", userId)
      .gte("occurred_on", from)
      .lte("occurred_on", to),
    client
      .from("recurring_task_slots")
      .select("rule_id, occurred_on, start_time, duration_min, gcal_event_id")
      .eq("user_id", userId)
      .gte("occurred_on", from)
      .lte("occurred_on", to),
  ]);
  // Without the ticks a finished routine would read as open, so a failed part
  // fails the whole section.
  if (rules.error || done.error || slots.error) throw new Error("routines");

  return buildRoutines({
    date,
    rules: ((rules.data ?? []) as unknown as RuleRow[]).map(({ groups, ...rule }) => {
      const group = Array.isArray(groups) ? (groups[0] ?? null) : groups;
      return { ...rule, tag: group === null ? null : { label: group.name, color: group.color } };
    }),
    done: (done.data ?? []) as RoutineTick[],
    slots: (slots.data ?? []) as RoutineSlot[],
    clocks,
  });
}

/** How many proposals /approvals lists: the same rows it reads, counted. */
async function countApprovals(client: SupabaseClient, userId: string): Promise<number> {
  const { count, error } = await client
    .from("ai_audit_log")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .eq("status", "proposed");
  if (error || count === null) throw new Error("approvals");
  return count;
}

/** The two parts and the notes about them, to be spread into the live desk's data. */
export async function loadOldAppParts(
  client: SupabaseClient,
  userId: string,
  date: DateKey,
  /** Left out when the account's times are already on the desk's clock. */
  clocks?: Clocks,
): Promise<{ routines: DeskScreenData["routines"]; approvals: DeskScreenData["approvals"]; notes: string[] }> {
  const [routines, approvals] = await Promise.allSettled([
    readRoutines(client, userId, date, clocks),
    countApprovals(client, userId),
  ]);
  return {
    routines: routines.status === "fulfilled" ? routines.value : null,
    approvals: approvals.status === "fulfilled" ? approvals.value : null,
    notes: [
      ...(routines.status === "rejected" ? [OLD_APP_NOTES.routines] : []),
      ...(approvals.status === "rejected" ? [OLD_APP_NOTES.approvals] : []),
    ],
  };
}
