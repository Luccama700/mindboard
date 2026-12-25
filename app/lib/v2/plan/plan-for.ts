// "Plan for 14:00, 25 min": a task dropped on a calendar slot (plan 4.3,
// "Drops are verbs").
//
// Stage 4 will write the task's due_date, due_time and duration_min, and the
// engine then reads it as a fixed event and leaves it out of the candidates
// (engine/sources.ts `toFixedEvents`, and the dedupe in tick.ts and
// local/snapshot.ts). Stage 1 shows the same result on the sample without
// saving anything: this module makes the planner input that write would lead
// to, so the planner, and not the screen, decides the rest of the day.
//
// ONCE, AS A FIXED EVENT. The task leaves the candidates and joins the fixed
// events under the id the engine gives a time blocked task (`task:` and the
// task's id, tick.ts TASK_FIXED_PREFIX), so it can never also be offered as
// something to plan. That is the double offer `tasksToCandidates` would
// otherwise make (sources.ts, around line 200).
//
// Pure. No clock, no storage.

import { zonedIso, zonedWallTimeToUtcMs } from "@/app/lib/snapshots/zoned-time";
import type { Candidate, DateKey, FixedEvent, Instant, PlanInput } from "@/app/lib/v2/types";

/** The id prefix the engine gives a fixed event that stands for a task (tick.ts). */
export const PLANNED_TASK_PREFIX = "task:";

/** How long a task with no estimate is planned for, in minutes. */
export const PLAN_FOR_DEFAULT_MINUTES = 25;

/** Where a drop lands on the calendar, to the quarter hour. */
export const PLAN_FOR_STEP_MINUTES = 15;

/** One task planned for a slot, on this page only. */
export interface PlanFor {
  taskId: string;
  title: string;
  date: DateKey;
  /** Minutes after the day's midnight, in the user's zone. */
  minute: number;
  minutes: number;
}

export const PLAN_FOR_COPY = {
  /** The verb a calendar slot shows while a card is held over it. */
  verb: (when: string, minutes: number) => `Plan for ${when}, ${minutes} min`,
  /** What the desk says after the drop, on the sample. */
  done: (title: string, when: string, minutes: number) =>
    `Planned ${title} for ${when}, ${minutes} min. Sample, not saved.`,
  /** Why a drop is refused. */
  noTask: "Nothing to plan: link a group with an open task first.",
  notSample: "Saving comes in a later stage.",
  notToday: "Not today comes in a later stage.",
  finish: "Finish task comes in a later stage.",
  notOnDay: "That task is not on this day's list.",
  /** A group with a next task the sample's day does not hold (its name filled in). */
  notInDay: (group: string) => `${group}'s next task is not on today's list, so it can't be planned here.`,
  otherDay: "Planning another day comes in a later stage. Drop it on today.",
  /** The button that takes a plan on the sample back. */
  takeBack: "Take it back",
  takenBack: (title: string) => `Took back the plan for ${title}.`,
} as const;

/** "14:00" from minutes after midnight. */
export function minuteLabel(minute: number): string {
  const hours = Math.floor(minute / 60);
  const minutes = minute % 60;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

/** A pointer's minute in a day window, snapped to the quarter hour and kept inside it. */
export function snapMinute(raw: number, fromMinute: number, toMinute: number, minutes: number): number {
  const step = PLAN_FOR_STEP_MINUTES;
  const snapped = Math.round(raw / step) * step;
  const last = Math.max(fromMinute, toMinute - minutes);
  return Math.min(Math.max(snapped, fromMinute), last);
}

/** How long a candidate is planned for. */
export function planMinutes(candidate: Pick<Candidate, "minutes"> | undefined): number {
  const minutes = candidate?.minutes;
  return typeof minutes === "number" && Number.isFinite(minutes) && minutes > 0
    ? Math.round(minutes)
    : PLAN_FOR_DEFAULT_MINUTES;
}

function instantAt(date: DateKey, minute: number, timeZone: string): Instant {
  return zonedIso(zonedWallTimeToUtcMs(date, Math.floor(minute / 60), minute % 60, timeZone), timeZone);
}

/** The fixed event a planned task becomes. */
export function plannedEvent(plan: PlanFor, timeZone: string): FixedEvent {
  return {
    id: `${PLANNED_TASK_PREFIX}${plan.taskId}`,
    title: plan.title,
    start: instantAt(plan.date, plan.minute, timeZone),
    end: instantAt(plan.date, plan.minute + plan.minutes, timeZone),
    allDay: false,
    calendarId: null,
    location: null,
    countsTowardCap: false,
    source: "task",
  };
}

/**
 * The planner input with these tasks planned: each one out of the candidates
 * and in the fixed events, once. A later plan for the same task replaces the
 * earlier one. A task the input does not offer is left out: there is nothing
 * of it to move.
 */
export function withPlanFors(input: PlanInput, plans: readonly PlanFor[]): PlanInput {
  if (plans.length === 0) return input;
  const latest = new Map<string, PlanFor>();
  for (const plan of plans) latest.set(plan.taskId, plan);
  const offered = new Set(input.candidates.map((candidate) => candidate.id));
  const kept = [...latest.values()].filter((plan) => offered.has(plan.taskId));
  if (kept.length === 0) return input;
  const ids = new Set(kept.map((plan) => plan.taskId));
  const fixedIds = new Set(kept.map((plan) => `${PLANNED_TASK_PREFIX}${plan.taskId}`));
  return {
    ...input,
    candidates: input.candidates.filter((candidate) => !ids.has(candidate.id)),
    fixed: [
      ...input.fixed.filter((event) => !fixedIds.has(event.id)),
      ...kept.map((plan) => plannedEvent(plan, input.rules.timeZone)),
    ],
    // A block the planner had only planned for the task goes with it; one the
    // person started, finished or skipped stays, as the day's record.
    existing: input.existing.filter(
      (block) => block.state !== "planned" || block.taskId === null || !ids.has(block.taskId),
    ),
  };
}
