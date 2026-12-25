import "server-only";

// The account's calendar for the live desk: the week on screen and the week of
// the planned day, through the old app's own reader.
//
// `listEvents` IS THE ONE DOOR TO GOOGLE. The account's token is not readable by
// its own session (0058), so that function loads it on the server for the id it
// is given, and the id here is the one the session check returned.
//
// ONLY WHOLE WEEKS ARE ASKED FOR, one or two of them: Google's answer is cut at
// 250 events a calendar, and a long window would lose the end of itself without
// saying so. Every day the desk shows as covered was really read.

import { fromEngineEvent } from "@/app/lib/v2/calendar/types";
import { weekOf } from "@/app/lib/v2/calendar/grid";
import { dayBounds, minutesToMs, shiftDateKey } from "@/app/lib/v2/plan/day";
import type { DateKey, Instant, PlannerRules } from "@/app/lib/v2/types";
import { normalizeHex } from "@/app/lib/v2/view/appearance";
import { calendarScreenData } from "@/app/lib/v2/view/calendar";
import type { CalendarScreenData, ScreenCalendar } from "@/app/lib/v2/view/screen-data";
import { GoogleCalendarConnectionError, listEvents, type CalendarEvent } from "@/utils/google/calendar";

import { LiveReadError } from "./part";
import type { LiveGroup, LiveReader } from "./rows";

/** How many weeks either side of this one the week links reach. */
const REACH_WEEKS = 26;

export interface CalendarAsk {
  now: Instant;
  planner: PlannerRules;
  /** The planned day. */
  date: DateKey;
  /** The request's `week`, as it came. */
  weekParam: string | null;
}

/** The week's screen data with nothing on it: which week it is, and which links it has. */
function weekScreen(ask: CalendarAsk, events: CalendarEvent[], calendars: ScreenCalendar[]): CalendarScreenData {
  const monday = weekOf(ask.date)[0];
  return calendarScreenData({
    timeZone: ask.planner.timeZone,
    now: ask.now,
    rules: ask.planner,
    events: events.map((event) =>
      fromEngineEvent(event, { editable: event.writable, etag: null, recurring: false }),
    ),
    calendars,
    range: {
      from: shiftDateKey(monday, -7 * REACH_WEEKS),
      to: shiftDateKey(monday, 7 * REACH_WEEKS + 6),
    },
    wanted: ask.date,
    weekParam: ask.weekParam,
  });
}

export interface CalendarRead {
  events: CalendarEvent[];
  /** Google left a calendar out: an empty hour may not be a free one. */
  partial: boolean;
}

interface Window {
  startMs: number;
  endMs: number;
}

/** The planned day's week (and its small hours after Sunday), and the week shown when it is another. */
export function calendarWindows(ask: CalendarAsk): Window[] {
  const zone = ask.planner.timeZone;
  const whole = (days: DateKey[]): Window => ({
    startMs: minutesToMs(days[0], 0, zone),
    endMs: minutesToMs(shiftDateKey(days[6], 1), 0, zone),
  });
  const planned = whole(weekOf(ask.date));
  planned.endMs = Math.max(planned.endMs, dayBounds(ask.date, ask.planner).endMs);
  const shown = weekScreen(ask, [], []).week;
  return shown[0] === weekOf(ask.date)[0] ? [planned] : [planned, whole(shown)];
}

/** Every event of those weeks, each once, and whether a calendar is missing from them. Throws a `LiveReadError` that says whether Google needs a new sign-in. */
export async function readCalendar(reader: LiveReader, ask: CalendarAsk): Promise<CalendarRead> {
  let partial = false;
  try {
    const weeks = await Promise.all(
      calendarWindows(ask).map((window) =>
        listEvents(reader.userId, {
          timeMin: new Date(window.startMs).toISOString(),
          timeMax: new Date(window.endMs).toISOString(),
        }, () => {
          partial = true;
        }),
      ),
    );
    const byId = new Map<string, CalendarEvent>();
    for (const event of weeks.flat()) if (!byId.has(event.id)) byId.set(event.id, event);
    return { events: [...byId.values()], partial };
  } catch (error) {
    if (error instanceof GoogleCalendarConnectionError) throw new LiveReadError("calendar-off");
    throw error;
  }
}

/** What the old app saves for the account's main calendar when it pushes a task there. */
const MAIN_CALENDAR = "primary";

/**
 * The tasks with the calendar their event was really read from. The old app
 * saves "primary" for the main calendar and Google's list names that calendar by
 * the account's address, so without this a pushed task is on the day twice: as
 * its event, and at its own time, which is hours away in another time zone.
 */
export function onReadCalendars<Row extends { gcal_event_id?: string | null; gcal_calendar_id?: string | null }>(
  rows: readonly Row[],
  events: readonly CalendarEvent[],
): Row[] {
  const readFrom = new Map<string, string>();
  for (const event of events) if (!readFrom.has(event.eventId)) readFrom.set(event.eventId, event.calendarId);
  return rows.map((row) => {
    if (row.gcal_calendar_id !== MAIN_CALENDAR || !row.gcal_event_id) return row;
    const calendar = readFrom.get(row.gcal_event_id);
    return calendar === undefined ? row : { ...row, gcal_calendar_id: calendar };
  });
}

/**
 * The calendars the events came from. One that a task group is linked to wears
 * the group's name and colour, as on the old app's calendar; any other keeps
 * Google's.
 */
export function calendarsOf(events: readonly CalendarEvent[], groups: readonly LiveGroup[]): ScreenCalendar[] {
  const linked = new Map<string, LiveGroup>();
  for (const group of groups) {
    const id = group.google_calendar_id;
    if (id === null || id === "" || group.archived === true || linked.has(id)) continue;
    if ((group.name ?? "").trim() !== "") linked.set(id, group);
  }
  const out = new Map<string, ScreenCalendar>();
  for (const event of events) {
    if (out.has(event.calendarId)) continue;
    const group = linked.get(event.calendarId);
    out.set(event.calendarId, {
      id: event.calendarId,
      label: group?.name?.trim() ?? event.calendarSummary,
      color: normalizeHex(group?.color) ?? normalizeHex(event.calendarColor),
      writable: event.writable,
    });
  }
  return [...out.values()];
}

/** The week on screen, from the events that were read for it. */
export function calendarScreen(
  ask: CalendarAsk,
  events: CalendarEvent[],
  groups: readonly LiveGroup[],
): CalendarScreenData {
  return { ...weekScreen(ask, events, calendarsOf(events, groups)), liveClock: true };
}
