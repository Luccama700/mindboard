import "server-only";

// The account's own rows, as the live desk needs them.
//
// THE CLIENT IS THE SIGNED-IN PERSON'S OWN. Row level security decides what it
// may read, and every query names the account as well, so nothing here depends
// on only one of the two.
//
// A REFUSED READ THROWS. The old app's loaders answer an error with an empty
// list, which on this desk would read as "nothing to do today". So the lists are
// asked for here, with the same tables and filters, and an error is an error.
//
// `user_settings` IS READ BY NAMED COLUMNS ONLY: the same row holds the
// account's keys.

import type { SupabaseClient } from "@supabase/supabase-js";

import type { DoneRow } from "../compose/quests";
import { OPEN_TASK_STATUSES, type EngineTaskRow } from "../engine/sources";
import { fromRulesRow } from "../store/mappers";
import type { RulesDocument } from "../store/types";
import { LiveReadError } from "./part";

/** Who is asking. The page's `Viewer` fits; made nowhere but where the session is checked. */
export interface LiveReader {
  readonly userId: string;
  readonly client: SupabaseClient;
}

/** The most open tasks one desk holds: what the database hands over in one answer. */
export const MAX_OPEN_TASKS = 1_000;
const MAX_DONE = 1_000;

export interface LiveSettings {
  timezone: string | null;
  wakeStartHour: number | null;
  wakeEndHour: number | null;
  dailySpendEstimate: number | null;
}

export interface LiveGroup {
  id: string;
  name: string | null;
  color: string | null;
  archived: boolean | null;
  google_calendar_id: string | null;
}

function numberOrNull(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

/** The account's settings, or all null for an account that never saved any. */
export async function readSettings({ client, userId }: LiveReader): Promise<LiveSettings> {
  const { data, error } = await client
    .from("user_settings")
    .select("timezone, wake_start_hour, wake_end_hour, daily_spend_estimate")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw new LiveReadError();
  return {
    timezone: typeof data?.timezone === "string" ? data.timezone : null,
    wakeStartHour: numberOrNull(data?.wake_start_hour),
    wakeEndHour: numberOrNull(data?.wake_end_hour),
    dailySpendEstimate: numberOrNull(data?.daily_spend_estimate),
  };
}

/** The planner's own rules for the account, or null when it has none, which is the ordinary case. */
export async function readRulesDocument({ client, userId }: LiveReader): Promise<RulesDocument | null> {
  const { data, error } = await client
    .from("v2_rules")
    .select("user_id, enabled, rules")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw new LiveReadError();
  // `enabled` is the engine's own switch (the ten minute tick), not the desk's.
  return data === null ? null : fromRulesRow(data).rules;
}

/** Every group, archived ones too: an open task may still sit in one. In the old app's order. */
export async function readGroups({ client, userId }: LiveReader): Promise<LiveGroup[]> {
  const { data, error } = await client
    .from("groups")
    .select("id, name, color, archived, google_calendar_id")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .order("id", { ascending: true });
  if (error) throw new LiveReadError();
  return (data ?? []) as LiveGroup[];
}

/** The open tasks, the dated ones first, so a list that is cut loses undated ones. */
export async function readOpenTasks({ client, userId }: LiveReader): Promise<EngineTaskRow[]> {
  const { data, error } = await client
    .from("tasks")
    .select(
      "id, title, group_id, due_date, due_time, status, estimated_minutes, duration_min, gcal_event_id, gcal_calendar_id",
    )
    .eq("user_id", userId)
    .in("status", [...OPEN_TASK_STATUSES])
    .order("due_date", { ascending: true, nullsFirst: false })
    .order("id", { ascending: true })
    .limit(MAX_OPEN_TASKS);
  if (error) throw new LiveReadError();
  return (data ?? []) as EngineTaskRow[];
}

/** The tasks finished since an instant, newest first. */
export async function readDoneTasks({ client, userId }: LiveReader, since: string): Promise<DoneRow[]> {
  const { data, error } = await client
    .from("tasks")
    .select("id, title, group_id, status, completed_at, gcal_event_id, gcal_calendar_id")
    .eq("user_id", userId)
    .eq("status", "done")
    .gte("completed_at", since)
    .order("completed_at", { ascending: false })
    .limit(MAX_DONE);
  if (error) throw new LiveReadError();
  return (data ?? []) as DoneRow[];
}

/** The calendars an income source is linked to: their events count toward a weekly cap. */
export async function readIncomeCalendars({ client, userId }: LiveReader): Promise<string[]> {
  const { data, error } = await client
    .from("income_sources")
    .select("calendar_id")
    .eq("user_id", userId);
  if (error) throw new LiveReadError();
  return ((data ?? []) as Array<{ calendar_id: string | null }>)
    .map((row) => row.calendar_id)
    .filter((id): id is string => id !== null && id !== "");
}
