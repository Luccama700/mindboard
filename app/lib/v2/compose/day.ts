// One day of the desk, composed from rows somebody else read. Pure: rows, a clock
// and a day in, one planner input and what goes beside it out.
//
// Moved out of the snapshot loader (../local/snapshot.ts) when the live source
// came to need the same day, so that the two cannot come to plan it by two sets
// of rules. Everything here is as it was written there: candidates come from
// `tasksToCandidates` and the day's fixed things from `toFixedEvents`, the two
// functions the live tick uses.
//
// NOTHING HERE READS: no file, no database, no clock.

import { zonedDateKey } from "@/app/lib/snapshots/zoned-time";
import { energyAsk } from "@/app/lib/v2/asks/builders";
import { openAsk } from "@/app/lib/v2/asks/lifecycle";
import {
  tasksToCandidates,
  toFixedEvents,
  unionHours,
  type EngineCalendarEvent,
  type EngineTaskRow,
} from "@/app/lib/v2/engine/sources";
import { fixedTaskId } from "@/app/lib/v2/engine/tick";
import { weekStartKey } from "@/app/lib/v2/plan/cap";
import {
  dayBounds,
  dayDiff,
  maybeInstantMs,
  minutesToMs,
  planningDate,
  shiftDateKey,
  type MsInterval,
} from "@/app/lib/v2/plan/day";
import type { EngineUser, RulesDocument } from "@/app/lib/v2/store/types";
import type {
  Candidate,
  DateKey,
  FixedEvent,
  Instant,
  PlanInput,
  PlannerRules,
} from "@/app/lib/v2/types";
import type { PlacedTask, TaskTag, TodayScreenData } from "@/app/lib/v2/view/screen-data";

import { groupIdsOf, groupTag, isRealDateKey, type TaggedGroup } from "./rows";

/** How far the `date` parameter may move the day, in either direction. */
const DATE_PARAM_DAYS = 14;

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * The day to plan: the one `now` falls on, or the asked-for day when it is a
 * real date within a fortnight. Anything else is ignored rather than refused,
 * because the parameter is in a URL and a bad one must not cost the screen.
 */
export function plannedDate(now: Instant, rules: PlannerRules, dateParam: string | null): DateKey {
  const today = planningDate(now, rules);
  if (dateParam === null || !isRealDateKey(dateParam)) return today;
  return Math.abs(dayDiff(today, dateParam)) <= DATE_PARAM_DAYS ? dateParam : today;
}

/** A date column as it stands, an instant as the day it falls on in the zone. */
export function dateKeyOf(value: string, timeZone: string): DateKey | null {
  if (DATE_ONLY.test(value)) return value;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? zonedDateKey(ms, timeZone) : null;
}

/**
 * The instants an event covers, read the way `toFixedEvents` reads it: an all
 * day event spans whole local days, a timed one carries its own offset. Null
 * for a pair that cannot be read, which is also how `toFixedEvents` drops it.
 */
function eventSpan(event: EngineCalendarEvent, timeZone: string): MsInterval | null {
  if (event.allDay) {
    const from = dateKeyOf(event.start, timeZone);
    if (from === null) return null;
    const to = dateKeyOf(event.end, timeZone) ?? shiftDateKey(from, 1);
    return {
      startMs: minutesToMs(from, 0, timeZone),
      endMs: minutesToMs(to, 0, timeZone),
    };
  }
  const startMs = maybeInstantMs(event.start);
  const endMs = maybeInstantMs(event.end);
  return startMs === null || endMs === null ? null : { startMs, endMs };
}

function fixedSpan(event: FixedEvent): MsInterval | null {
  const startMs = maybeInstantMs(event.start);
  const endMs = maybeInstantMs(event.end);
  return startMs === null || endMs === null ? null : { startMs, endMs };
}

/**
 * Is this fixed thing on the day, by the rule the live read judges it by?
 *
 * The two halves differ, and the difference matters once a day a night. A
 * CALENDAR event belongs to every day it touches, because that is what the
 * calendar window returns. A TASK's own slot belongs to the one day its START
 * falls on (the engine's `taskOnDay`): a task timed for 23:50 with half an hour
 * on it runs past midnight, and on an overlap rule it would come back the next
 * morning as a stop that has already ended and, worse, be withheld from that
 * day's candidates because something on the day already stood for it.
 */
function onFixedDay(event: FixedEvent, bounds: MsInterval): boolean {
  const span = fixedSpan(event);
  if (span === null) return false;
  if (event.source !== "task") return onDay(span, bounds);
  return span.startMs >= bounds.startMs && span.startMs < bounds.endMs;
}

/**
 * Is any of this on the day? Strictly, at both ends: an all day event ends at
 * the next local midnight, which is exactly where the following day begins, so
 * yesterday's notice is not today's.
 */
function onDay(span: MsInterval | null, bounds: MsInterval): boolean {
  return span !== null && span.startMs < bounds.endMs && span.endMs > bounds.startMs;
}

/** The parts of a span that fall outside one day. */
function outside(span: MsInterval, dayStartMs: number, dayEndMs: number): MsInterval[] {
  const parts: MsInterval[] = [];
  if (span.startMs < dayStartMs) {
    parts.push({ startMs: span.startMs, endMs: Math.min(span.endMs, dayStartMs) });
  }
  if (span.endMs > dayEndMs) {
    parts.push({ startMs: Math.max(span.startMs, dayEndMs), endMs: span.endMs });
  }
  return parts.filter((part) => part.endMs > part.startMs);
}

/**
 * The capped hours already on the OTHER six days of the planning day's week:
 * the timed events on the cap calendars, clipped to Monday to Sunday, minus the
 * planning day's own bounds, counted as a union so two records of one shift
 * count once. All day events are skipped, as the live read skips them: a day
 * long marker is not a day of work.
 *
 * A folder with no calendar reports 0 rather than a full week: there the absence
 * is a known fact about the snapshot, and the notice says so. The live source
 * fails closed instead (`capUnknown` below), because an unreadable calendar
 * might be hiding a shift.
 */
function capHoursElsewhere(
  events: readonly EngineCalendarEvent[],
  capCalendarIds: ReadonlySet<string>,
  date: DateKey,
  rules: PlannerRules,
): number {
  const zone = rules.timeZone;
  const monday = weekStartKey(date);
  const weekFromMs = minutesToMs(monday, 0, zone);
  const weekToMs = minutesToMs(shiftDateKey(monday, 7), 0, zone);
  const day = dayBounds(date, rules);

  const spans: MsInterval[] = [];
  for (const event of events) {
    if (event.allDay || !capCalendarIds.has(event.calendarId)) continue;
    const span = eventSpan(event, zone);
    if (span === null || span.endMs <= span.startMs) continue;
    const startMs = Math.max(span.startMs, weekFromMs);
    const endMs = Math.min(span.endMs, weekToMs);
    if (endMs <= startMs) continue;
    spans.push(...outside({ startMs, endMs }, day.startMs, day.endMs));
  }
  return unionHours(spans);
}

/**
 * Each candidate's group, as a name and the colour the user chose for it. A
 * task with no group has no tag, and so does one whose group has no name or no
 * colour: the screen derives a readable text colour from this, and it cannot do
 * that with an empty string.
 */
function tagsFor(
  candidates: Candidate[],
  tasks: readonly EngineTaskRow[],
  groups: readonly TaggedGroup[],
): Record<string, TaskTag> {
  const byGroup = new Map<string, TaskTag>();
  for (const group of groups) {
    const tag = groupTag(group);
    if (tag !== null) byGroup.set(group.id, tag);
  }
  const groupOfTask = new Map(tasks.map((task) => [task.id, task.group_id]));

  const tags: Record<string, TaskTag> = {};
  for (const candidate of candidates) {
    const groupId = groupOfTask.get(candidate.id) ?? null;
    if (groupId === null) continue;
    const tag = byGroup.get(groupId);
    if (tag !== undefined) tags[candidate.id] = { ...tag };
  }
  return tags;
}

/** Everything one day is composed from, as whoever read it hands it over. */
export interface DayParts {
  userId: string;
  /** In the zone the day is read in: everything below is told on this one clock. */
  planner: PlannerRules;
  /** The zone the tasks' own times were written in, when it is not the planner's. */
  taskZone?: string;
  document: RulesDocument;
  tasks: EngineTaskRow[];
  groups: readonly TaggedGroup[];
  /** The week's events, or as many as were read. */
  events: readonly EngineCalendarEvent[];
  /** The calendars whose events count toward the weekly cap. */
  capCalendarIds: Set<string>;
  /**
   * The capped hours are NOT known (the calendar or the income list could not be
   * read). The week then counts as full, as the engine's tick has it: a cap
   * models a hard limit, so it must never be given a confident low number.
   */
  capUnknown?: boolean;
}

/** What the day's parts make: all of the screen's day but where it came from. */
export type ComposedDay = Pick<
  TodayScreenData,
  "input" | "placed" | "lanes" | "feedLabels" | "openAsks" | "tags" | "groupIds"
>;

/** The day `date` at `at` (a whole second), from its parts. */
export function composeDay(parts: DayParts, at: Instant, date: DateKey): ComposedDay {
  const { userId, planner, document, tasks, groups, events, capCalendarIds } = parts;
  const zone = planner.timeZone;
  const taskZone = parts.taskZone ?? zone;
  const bounds = dayBounds(date, planner);

  const fixed = toFixedEvents(
    events.filter((event) => onDay(eventSpan(event, zone), bounds)),
    tasks,
    capCalendarIds,
    zone,
    taskZone,
  ).filter((event) => onFixedDay(event, bounds));

  // A task that already has a slot today is on the day once, as a fixed event.
  // Left in the candidate list, the planner would book a second block for work
  // that is already placed. It is handed over beside the list (`placed`), with
  // the hour it is really on, so that nothing counts it as gone.
  const slots = new Map<string, FixedEvent>();
  for (const event of fixed) {
    const id = fixedTaskId(event);
    if (id !== null) slots.set(id, event);
  }
  const user: EngineUser = { userId, timeZone: zone, rules: document };
  const open = tasksToCandidates(tasks, user, new Set<string>(), taskZone);
  const candidates = open.filter((candidate) => !slots.has(candidate.id));
  const placed = open.flatMap((task): PlacedTask[] => {
    const slot = slots.get(task.id);
    if (slot === undefined) return [];
    return [{ ...task, due: slot.allDay ? task.due : slot.start, until: slot.end }];
  });

  const input: PlanInput = {
    date,
    now: at,
    rules: planner,
    energy: null,
    mode: "normal",
    fixed,
    candidates,
    week: {
      capHoursElsewhere:
        parts.capUnknown === true && planner.weeklyHourCap !== null
          ? planner.weeklyHourCap
          : capHoursElsewhere(events, capCalendarIds, date, planner),
      incomeHoursElsewhere: 0,
      gymSessionsDone: 0,
    },
    existing: [],
  };

  // The real ask, so the three options on the screen are the real ones and
  // answering one replans the day.
  const { ask } = openAsk(
    energyAsk(date, userId, planner, at),
    [],
    () => `energy-${date}`,
  );

  return {
    input,
    placed,
    lanes: document.lanes.map((lane) => ({
      key: lane.key,
      label: lane.label,
      color: lane.color,
    })),
    feedLabels: { ...document.feedLabels },
    openAsks: [ask],
    tags: tagsFor([...candidates, ...placed], tasks, groups),
    groupIds: groupIdsOf(tasks),
  };
}
