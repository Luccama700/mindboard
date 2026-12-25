// The old app's routines (recurring_tasks) as the desk shows them: what lands on
// the planned day, whether it was ticked, and when the others come round next.
//
// READ ONLY. An occurrence is worked out from its rule, never stored, exactly as
// the old stream does (app/lib/recurrence.ts holds the one rule for "does it
// land on this day"). A time agreed for one day (a slot) wins over the rule's
// own time, and a routine that was made into a calendar event for the day says
// so, because the calendar shows that one.
//
// A missed routine is not a debt: a day that passed unticked is simply gone, so
// nothing here counts what was not done.
//
// Pure. No DOM, no clock, no reads.

import { nextOccurrenceKey, taskRuleLandsOn, type TaskRecurrence } from "@/app/lib/recurrence";

import type { DateKey } from "../types";
import type { TaskTag } from "./screen-data";

/** One rule, as the source holds it. */
export interface RoutineRule extends TaskRecurrence {
  id: string;
  title: string;
  /** "HH:MM" or "HH:MM:SS", or null when it has no time. */
  due_time: string | null;
  duration_min: number | null;
  tag: TaskTag | null;
}

/** A time agreed for one rule on the planned day. */
export interface RoutineSlot {
  rule_id: string;
  start_time: string;
  duration_min: number | null;
  /** Set when that day's occurrence was made into a calendar event. */
  gcal_event_id: string | null;
}

export interface RoutineRow {
  id: string;
  title: string;
  /** "Every day", "Mon, Wed and Fri", "Day 5 of the month", "Every 3 days". */
  schedule: string;
  /** "HH:MM", or null when it has no time. */
  time: string | null;
  minutes: number | null;
  tag: TaskTag | null;
  /** Ticked for the planned day. Always false for one that is not on it. */
  done: boolean;
  onCalendar: boolean;
  /** The day it comes round next, for one that is not on the planned day. */
  next: DateKey | null;
}

export interface RoutinesScreenData {
  date: DateKey;
  /** What lands on the planned day: by time, then the ones with no time. */
  today: RoutineRow[];
  /** The rest, soonest first. */
  later: RoutineRow[];
}

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** "Mon", "Mon and Fri", "Mon, Wed and Fri". */
function listOf(words: readonly string[]): string {
  if (words.length < 2) return words.join("");
  return `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;
}

/** The rule in plain words. */
export function scheduleLabel(rule: TaskRecurrence): string {
  if (rule.frequency === "weekly") {
    // Monday first, as the calendar's weeks are.
    const days = [1, 2, 3, 4, 5, 6, 0].filter((day) => rule.weekdays?.includes(day) === true);
    if (days.length === 0) return "Every week";
    return days.length === 7 ? "Every day" : listOf(days.map((day) => DAYS[day]));
  }
  if (rule.frequency === "monthly") {
    return rule.day_of_month === null ? "Every month" : `Day ${rule.day_of_month} of the month`;
  }
  if (rule.frequency === "custom" && rule.interval_days !== null && rule.interval_days > 1) {
    return `Every ${rule.interval_days} days`;
  }
  return "Every day";
}

/** "09:05" from "09:05:00". Null for anything that is not a clock. */
function clockOf(time: string | null): string | null {
  const match = /^([01]\d|2[0-3]):([0-5]\d)/.exec(time ?? "");
  return match === null ? null : `${match[1]}:${match[2]}`;
}

/** The key as a date: `taskRuleLandsOn` reads only its calendar parts, so no zone is involved. */
function dateOf(key: DateKey): Date {
  const [year, month, day] = key.split("-").map(Number);
  return new Date(year, month - 1, day);
}

/** By code unit, never by locale: a server and a browser must sort alike. */
const compareText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

export function buildRoutines(input: {
  date: DateKey;
  rules: readonly RoutineRule[];
  /** The rules ticked on `date`. */
  doneRuleIds: readonly string[];
  /** The times agreed for `date`. */
  slots: readonly RoutineSlot[];
}): RoutinesScreenData {
  const done = new Set(input.doneRuleIds);
  const slots = new Map(input.slots.map((slot) => [slot.rule_id, slot]));
  const today: RoutineRow[] = [];
  const later: RoutineRow[] = [];

  for (const rule of input.rules) {
    const lands = taskRuleLandsOn(rule, dateOf(input.date));
    const slot = lands ? slots.get(rule.id) : undefined;
    const row: RoutineRow = {
      id: rule.id,
      title: rule.title,
      schedule: scheduleLabel(rule),
      time: clockOf(slot?.start_time ?? null) ?? clockOf(rule.due_time),
      minutes: slot?.duration_min ?? rule.duration_min,
      tag: rule.tag,
      done: lands && done.has(rule.id),
      onCalendar: slot?.gcal_event_id != null,
      next: lands ? null : nextOccurrenceKey(rule, input.date),
    };
    (lands ? today : later).push(row);
  }

  today.sort((a, b) => compareText(a.time ?? "99:99", b.time ?? "99:99") || compareText(a.title, b.title));
  later.sort((a, b) => compareText(a.next ?? "9999", b.next ?? "9999") || compareText(a.title, b.title));
  return { date: input.date, today, later };
}

export const ROUTINES_COPY = {
  heading: "Routines",
  none: "No routines on this day.",
  done: "done",
  onCalendar: "on the calendar",
  /** "Next Fri 17 April" */
  next: "Next {day}",
  more: "{n} on other days",
  less: "Hide the other days",
} as const;
