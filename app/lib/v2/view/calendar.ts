// The calendar as data: one week of events in, positioned chips out.
//
// TWO RULES THIS FILE EXISTS TO HOLD, the same two as today.ts:
//
//  1. The pane branches on nothing and measures one thing only, the height of
//     an hour (see "THE ONE NUMBER THE PANE MEASURES" below). Every fraction,
//     every column and every word it draws is decided here, where it can be
//     tested without a browser.
//  2. Every static string the calendar prints lives in CALENDAR_COPY, which is
//     what makes the copy rules (no em dash, no en dash) walkable by a test.
//
// IT DECIDES NO DAY AND NO TIME ITSELF. Which day a thing belongs to and how
// tall it is come from `layoutDay` and `layoutAllDay` in the calendar engine,
// which already hold the hard rules: a minute on the grid is a WALL CLOCK minute
// (so 09:00 is nine hours down a daylight saving day as well), membership of a
// day is decided on instants against the day's two midnights (so an event ending
// at exactly midnight is not drawn again at the top of the next morning), and
// the fifteen minute floor is applied first. This file maps their minutes onto
// the window the screen is drawing, adds the words, and deals the overlap
// columns once more on the DRAWN height (see `packDrawn`), which is the one
// thing the engine cannot know.
//
// THE WINDOW IS 08:00 TO MIDNIGHT, AND EVENTS DO NOT STRETCH IT. It used to be
// widened for every event of the week, so one event that ran on past midnight
// pulled all seven columns back to 00:00, and the owner's week read as squished
// by the night hours (18 Nov). Now the window starts at 08:00, or at the hour of
// the week's earliest wake when that is earlier (so the now line is on the grid
// from the moment the day starts), and it ends at midnight. An event that runs
// past either edge is cut there and marked as running on, and one wholly before
// the window is drawn as a short chip at its top edge, marked the same way, with
// its own times in its words. Nothing on the day is ever left off the grid.
//
// A CHIP IS NEVER A SLIVER, AND NEVER PAINTS OVER A NEIGHBOUR. The stylesheet
// draws every chip at least CHIP_MIN_PX tall. A fifteen minute event at the
// thinnest hour the canvas allows (HOUR_MIN_PX) would be 7px, so the columns are
// dealt on the time that 22px stands for at the hour height the grid is really
// drawn at (`chipFloorMinutes`): two short things close together go side by
// side instead of on top of each other.
//
// THE ONE NUMBER THE PANE MEASURES is that hour height, and it is all it
// measures: the view still decides every column. Dealt on the thinnest hour
// alone, every 22px of chip stood for 48 minutes, so an ordinary morning of back
// to back half hour meetings zig-zagged in two half width columns on a desk
// whose hours are 50px tall, where each chip is 25px and touches nothing (23
// Dec). Until the pane has measured (on the server, on the first render, in an
// agenda, in a test with no layout) the deal is on HOUR_MIN_PX, which is never
// wrong about overlap, only cautious.
//
// A BLOCK THE PLANNER PLACED NEVER MOVES IT, and it is not drawn on the calendar
// at all when it lies wholly outside the window (it is still on the day's own
// line). Let in like an event, one block at 00:10 on the morning after pulled
// the start of all seven columns back to midnight.
//
// TODAY IS THE PLANNING DATE, handed over by the source, never read off the
// clock. The planner keeps the previous day until lights out, which can be after
// midnight, and the day being lived is the one the calendar has to mark.
//
// A DAY THAT IS NOT COVERED IS NOT AN EMPTY DAY. The source says which days its
// calendar can speak for, and a day outside that gets no chips, is flagged, and
// is left out of the count that decides whether the week reads as empty. The
// pane then says so in words. This is the single most important thing in the
// file: a missing day that looked free would be read as "nothing on", and
// something would be planned over the top of it.

import { zonedClockMinutes, zonedDateKey } from "@/app/lib/snapshots/zoned-time";
import { layoutAllDay, layoutDay, weekOf } from "@/app/lib/v2/calendar/grid";
import {
  MINUTES_PER_DAY,
  type AllDayPlaced,
  type CalEvent,
  type TimedPlaced,
} from "@/app/lib/v2/calendar/types";
import {
  dayDiff,
  dayWindow,
  maybeInstantMs,
  shiftDateKey,
  wallMinutes,
  weekdayOf,
} from "@/app/lib/v2/plan/day";
import { PLANNED_TASK_PREFIX } from "@/app/lib/v2/plan/plan-for";
import type { DateKey, Instant, PlannerRules } from "@/app/lib/v2/types";
import { clockLabel, dayLabel, timeRangeLabel, weekLabel } from "@/app/lib/v2/view/format";
import type {
  CalendarScreenData,
  ScreenCalendar,
} from "@/app/lib/v2/view/screen-data";

/** One block the planner put on today, as the calendar draws it. */
export interface PlannedBlock {
  id: string;
  title: string;
  start: Instant;
  end: Instant;
  /** The task it is for, when it is for one: room view hides a private task's title. */
  taskId?: string | null;
}

export interface CalendarChip {
  id: string;
  kind: "event" | "planned";
  title: string;
  /** "13:00 to 14:00". */
  time: string;
  calendar: string | null; // the calendar's label; null for a planned block
  /**
   * The calendar the event comes from, by id; null for a planned block. Read
   * by the desk to match a block to a concern by data, never by title.
   */
  calendarId: string | null;
  /** The task a planned block is for, or that a task with its own time is, by id; null for any other event. */
  taskId: string | null;
  color: string | null; // the calendar's colour; null takes the accent
  location: string | null;
  /** Fractions of the visible window: 0 is its top, 1 its bottom. */
  top: number;
  height: number;
  column: number;
  columnCount: number;
  continuesBefore: boolean;
  continuesAfter: boolean;
  recurring: boolean;
}

export interface CalendarDayView {
  date: DateKey;
  /** "Tuesday 10 November", the label of the day's list. */
  label: string;
  weekday: string; // "Tue"
  dayNumber: string; // "10"
  isToday: boolean;
  covered: boolean;
  /**
   * Three days: today and the two after it, pulled back so all three are in the
   * week (Friday to Sunday when today is the Saturday or the Sunday), or the
   * first three when today is not in the week.
   */
  near: boolean;
  chips: CalendarChip[]; // timed, in start order
  allDay: string[]; // titles of the all day events on this day, for the agenda
}

export interface CalendarAllDaySpan {
  /**
   * The row's key, which is NOT always the event's id: a span cut by a day the
   * source cannot speak for becomes two rows, and two rows of one list cannot
   * share a key. Use it to draw, never to say which event this is.
   */
  id: string;
  /** The event, always, cut or not. This is the one to match an event by. */
  eventId: string;
  title: string;
  /** The calendar the event comes from, by id. */
  calendarId: string;
  color: string | null;
  firstIndex: number;
  lastIndex: number;
  row: number;
  continuesBefore: boolean;
  continuesAfter: boolean;
}

export interface CalendarView {
  weekLabel: string;
  /** The near days alone ("24 to 26 December"): the heading of the three day layout. */
  nearLabel: string;
  days: CalendarDayView[];
  allDay: CalendarAllDaySpan[];
  allDayRows: number;
  /** The visible window, whole hours. */
  fromMinute: number;
  toMinute: number;
  hours: Array<{ label: string; top: number }>; // one per hour line, "09:00"
  /**
   * Where the now line sits in today's column, or null when it is not on screen:
   * today is not a covered day of this week, the instant is not ON the day marked
   * today (after midnight, before lights out), or it is outside the window.
   */
  nowTop: number | null;
  nowLabel: string;
  /** Only the calendars with something on this week, in the data's order. */
  legend: Array<{ id: string; label: string; color: string | null }>;
  /** Covered days exist and none of them has anything on it. */
  empty: boolean;
  prevWeek: DateKey | null;
  nextWeek: DateKey | null;
  thisWeek: DateKey | null;
}

/** Every static string the calendar prints. */
export const CALENDAR_COPY = {
  heading: "Calendar",
  planned: "Planned",
  /** What a task with a time of its own is under, beside the real calendars. */
  tasks: "Tasks",
  /** A day this source has no calendar data for. Never "nothing on". */
  notCovered: "Not in this copy",
  nothing: "Nothing on the calendar",
  /** A source that holds no calendar at all (the Week page says so). */
  noCalendar: "No calendar in this copy",
  allDay: "All day",
  previous: "Previous week",
  next: "Next week",
  thisWeek: "This week",
  now: "Now",
  readOnly: "Read only for now. Change events in Google Calendar.",
} as const;

/**
 * What an event whose calendar nothing knows about is called.
 *
 * A snapshot folder need not list its calendars, and a list it does carry can
 * be short of one. The event is still real, so it keeps its place and its words
 * and loses only the name and the colour: dropping it would hide something that
 * is on the day, which is the one thing this screen must never do.
 */
const UNKNOWN_CALENDAR = "Calendar";

/**
 * The id tasks with a time of their own are listed under, as if on one calendar
 * (compose/timed.ts). No calendar of Google's has it.
 */
export const TASKS_CALENDAR = "v2-tasks";

/** The marker on a planned block's stand-in event. It never reaches the view. */
const PLANNED_CALENDAR = "planned-block";

const MINUTES_PER_HOUR = 60;

/** Where the grid starts unless a wake is earlier: 08:00. */
export const CALENDAR_FROM_MINUTE = 8 * MINUTES_PER_HOUR;
/** Where the grid ends: midnight. Nothing stretches it. */
export const CALENDAR_TO_MINUTE = MINUTES_PER_DAY;
/** The thinnest hour the canvas draws, in px. calendar.css holds the same number. */
export const HOUR_MIN_PX = 28;
/** The least a chip is drawn, in px. calendar.css holds the same number. */
export const CHIP_MIN_PX = 22;
/**
 * The minutes CHIP_MIN_PX stands for at the thinnest hour, rounded up: the
 * height the overlap columns are dealt on. A chip's drawn bottom is its top
 * plus 1px plus at least 22px, and the next chip in its column starts 1px below
 * its own top, so 22px of hour is all the room a chip needs. 48 minutes.
 */
export const CHIP_FLOOR_MINUTES = Math.ceil((CHIP_MIN_PX * MINUTES_PER_HOUR) / HOUR_MIN_PX);
/**
 * How far from the bottom of the window a chip has to start before the
 * stylesheet lifts it to fit, at the thinnest hour, rounded up. The lifted chip
 * sits CHIP_MIN_PX + 1 above the bottom, and the chip above it in its column
 * may end 1px below its own floor, so 24px of hour: 52 minutes.
 */
export const CHIP_LIFT_MINUTES = Math.ceil(((CHIP_MIN_PX + 2) * MINUTES_PER_HOUR) / HOUR_MIN_PX);

/**
 * The hour height the columns are dealt on: what the pane measured, rounded
 * down to a whole px (so a fraction can only make the deal more cautious), and
 * never under HOUR_MIN_PX, which the stylesheet guarantees. Anything that is
 * not a real measurement (none yet, 0 from a hidden grid, NaN) is HOUR_MIN_PX.
 */
export function dealtHourPx(measured: number | null | undefined): number {
  if (measured === null || measured === undefined || !Number.isFinite(measured)) {
    return HOUR_MIN_PX;
  }
  return Math.max(HOUR_MIN_PX, Math.floor(measured));
}

/** The minutes CHIP_MIN_PX stands for at `hourPx`, rounded up. 48 at 28px. */
export function chipFloorMinutes(hourPx: number = HOUR_MIN_PX): number {
  return Math.ceil((CHIP_MIN_PX * MINUTES_PER_HOUR) / dealtHourPx(hourPx));
}

/** CHIP_LIFT_MINUTES at `hourPx`, rounded up. 52 at 28px. */
export function chipLiftMinutes(hourPx: number = HOUR_MIN_PX): number {
  return Math.ceil(((CHIP_MIN_PX + 2) * MINUTES_PER_HOUR) / dealtHourPx(hourPx));
}
const DATE_KEY = /^\d{4}-\d{2}-\d{2}$/;
/** How many days the narrow grid shows. */
const NEAR_DAYS = 3;

// ------------------------------------------------------------------ the week

/**
 * Is this a date key that names a day which exists?
 *
 * The shape is not enough: "2026-13-45" matches it and every piece of date
 * arithmetic downstream would carry it forward as 2027-02-14. The day has to
 * survive the round trip, which is what `shiftDateKey` by nothing does.
 *
 * `isRealDateKey` in app/lib/v2/local/files.ts answers the same question by the
 * same rule and is NOT imported here: that module opens the door to the file
 * system, and this one is reached from a browser bundle.
 */
function isRealDay(value: string): boolean {
  return DATE_KEY.test(value) && shiftDateKey(value, 0) === value;
}

/**
 * The days an event is ON, from the first to the last, or null for a pair that
 * cannot be read.
 *
 * BOTH ENDS ARE EXCLUSIVE IN THE SAME WAY, and that is the whole point of this
 * function. Google's all day end is a date key the event does not reach, so the
 * last day covered is the day before it; a timed event's end is an instant it
 * does not reach either, so an event running to exactly midnight is on the day
 * it ran and NOT on the morning after. Taking the day the end instant falls on
 * put a Friday night shift on the Saturday: that day then went into a snapshot's
 * derived range, which made it covered with nothing on it, which draws as a free
 * Saturday the folder never said a word about. It is the same rule `layoutDay`
 * judges membership by, which is why the two now agree.
 *
 * An end at or before the start still covers its one day, which is not only a
 * fixture's doing: the live reader falls back to the start when Google sends no
 * end at all.
 */
export function eventDays(event: CalEvent, timeZone: string): [DateKey, DateKey] | null {
  if (event.allDay) {
    if (!DATE_KEY.test(event.start)) return null;
    const last =
      DATE_KEY.test(event.end) && dayDiff(event.start, event.end) > 0
        ? shiftDateKey(event.end, -1)
        : event.start;
    return [event.start, last];
  }
  const startMs = maybeInstantMs(event.start);
  if (startMs === null) return null;
  const endMs = maybeInstantMs(event.end) ?? startMs;
  return [
    zonedDateKey(startMs, timeZone),
    // The last moment the event holds, not the first it does not.
    zonedDateKey(Math.max(endMs - 1, startMs), timeZone),
  ];
}

/** Minutes from the start of `date` to an instant, by the wall clock. */
function dayMinutes(ms: number, date: DateKey, timeZone: string): number {
  return (
    dayDiff(date, zonedDateKey(ms, timeZone)) * MINUTES_PER_DAY +
    zonedClockMinutes(ms, timeZone)
  );
}

/**
 * The hours a day of this week normally spans: the earliest wake target across
 * its seven days to the latest lights out.
 *
 * THE START IS THE WAKE, NOT THE PLANNER'S WINDOW. `dayWindow` starts at the
 * later of the wake and `noFocusBefore`, which is a rule about what the planner
 * may place, not about when the day begins: a calendar starting there left the
 * now line off the grid between waking and the first focus hour. The wake is the
 * weekday's own wall clock, which is what a grid of wall clock rows wants. The
 * END is read through `dayWindow`, so the calendar and the planner agree about
 * when the day is over.
 *
 * Capped to one day. A lights out after midnight belongs to the next calendar
 * day (types.ts), which would otherwise ask for a window longer than the grid.
 */
function windowAcross(
  week: readonly DateKey[],
  rules: PlannerRules,
): { fromMinute: number; toMinute: number } {
  let from = MINUTES_PER_DAY;
  let to = 0;
  for (const date of week) {
    const wake = rules.wakeByWeekday[weekdayOf(date)] ?? rules.wakeByWeekday[0];
    from = Math.min(from, wallMinutes(wake));
    to = Math.max(to, dayMinutes(dayWindow(date, rules).endMs, date, rules.timeZone));
  }
  const fromMinute = clampMinute(from);
  return { fromMinute, toMinute: Math.max(clampMinute(to), fromMinute) };
}

function clampMinute(minute: number): number {
  return Math.min(MINUTES_PER_DAY, Math.max(0, Math.round(minute)));
}

/** What one source hands over before the week has been chosen. */
export interface CalendarSourceData {
  timeZone: string;
  now: Instant;
  /** The planner's rules, for the hours a day spans. */
  rules: PlannerRules;
  /** Every event the source holds. Narrowed to the week here. */
  events: readonly CalEvent[];
  calendars: readonly ScreenCalendar[];
  /** The days the events can speak for, inclusive. null: none of them. */
  range: { from: DateKey; to: DateKey } | null;
  /**
   * The planning date: the day the Today screen plans for the same request. It
   * is the day marked today, and the day whose week is shown when `weekParam`
   * does not pick another.
   */
  wanted: DateKey;
  /** The `week` search parameter, exactly as it arrived. */
  weekParam: string | null;
}

/**
 * One week of calendar, composed. Both sources go through this, so the rules
 * about which week is shown and which of its days are covered are written once.
 *
 * `weekParam` comes out of a URL, so a bad one is IGNORED rather than refused:
 * it has to be a day that exists, and the source has to cover at least one day
 * of the week it falls in. Anything else falls back to the week of `wanted`,
 * because a mistyped link must not cost the screen.
 */
export function calendarScreenData(source: CalendarSourceData): CalendarScreenData {
  const { range, timeZone } = source;
  const covers = (week: readonly DateKey[]) => week.some((date) => inRange(date, range));

  const asked =
    source.weekParam !== null && isRealDay(source.weekParam)
      ? weekOf(source.weekParam)
      : null;
  const week = asked !== null && covers(asked) ? asked : weekOf(nearestWanted(source));

  const mondayIfCovered = (monday: DateKey): DateKey | null =>
    covers(weekOf(monday)) ? monday : null;
  const thisMonday = weekOf(source.wanted)[0];

  return {
    timeZone,
    now: source.now,
    today: source.wanted,
    week,
    covered: week.filter((date) => inRange(date, range)),
    calendars: withoutRepeats(source.calendars),
    events: source.events
      .filter((event) => overlaps(event, week, timeZone))
      .map((event) => ({ ...event })),
    dayWindow: windowAcross(week, source.rules),
    prevWeek: mondayIfCovered(shiftDateKey(week[0], -7)),
    nextWeek: mondayIfCovered(shiftDateKey(week[0], 7)),
    thisWeek: thisMonday === week[0] ? null : mondayIfCovered(thisMonday),
  };
}

function inRange(date: DateKey, range: { from: DateKey; to: DateKey } | null): boolean {
  if (range === null) return false;
  return dayDiff(range.from, date) >= 0 && dayDiff(date, range.to) >= 0;
}

/**
 * The day whose week is shown by default: the one asked for, pulled into the
 * days the source can speak for when it falls outside them.
 *
 * A LOCAL SNAPSHOT IS A COPY, AND COPIES GO STALE. The wanted day comes from the
 * clock, so a folder exported last month covers no part of this week: every
 * column read "Not in this copy", and the three week links were all null because
 * none of the neighbouring weeks is covered either, so the weeks the folder DOES
 * hold could not be reached from the screen at all. Opening on the nearest week
 * it has is the difference between a stale copy and a wall of nothing.
 *
 * Only for the DEFAULT week. An explicit week that the source does not cover
 * still falls back here rather than being honoured, which is behaviour 5 and now
 * lands on this same week.
 */
function nearestWanted(source: CalendarSourceData): DateKey {
  const { range, wanted } = source;
  if (range === null) return wanted;
  // A range that ends before it starts covers nothing, and there is no nearest
  // day inside it to move to. It says the same as no range at all, so it is
  // read that way: the week asked for, with every day of it unknown. Moving to
  // one of its two ends would show a week and then call all of it unknown.
  if (dayDiff(range.from, range.to) < 0) return wanted;
  if (dayDiff(range.from, wanted) < 0) return range.from;
  if (dayDiff(wanted, range.to) < 0) return range.to;
  return wanted;
}

/** One entry per id, the first winning. A folder can list a calendar twice. */
function withoutRepeats(calendars: readonly ScreenCalendar[]): ScreenCalendar[] {
  const seen = new Set<string>();
  const out: ScreenCalendar[] = [];
  for (const calendar of calendars) {
    if (seen.has(calendar.id)) continue;
    seen.add(calendar.id);
    out.push({ ...calendar });
  }
  return out;
}

function overlaps(event: CalEvent, week: readonly DateKey[], timeZone: string): boolean {
  const days = eventDays(event, timeZone);
  if (days === null) return false;
  return dayDiff(days[0], week[week.length - 1]) >= 0 && dayDiff(week[0], days[1]) >= 0;
}

// ------------------------------------------------------------------ the view

/** A planned block as the layout sees it: an event on nobody's calendar. */
function asEvent(block: PlannedBlock): CalEvent {
  return {
    id: block.id,
    calendarId: PLANNED_CALENDAR,
    title: block.title,
    allDay: false,
    start: block.start,
    end: block.end,
    location: null,
    etag: null,
    editable: false,
    recurring: false,
  };
}

export function buildCalendarView(
  data: CalendarScreenData,
  planned: readonly PlannedBlock[],
  options: {
    /**
     * The height of one hour of the grid as the pane measured it, in px. Left
     * out (or not a real measurement) the columns are dealt on HOUR_MIN_PX.
     */
    hourPx?: number | null;
  } = {},
): CalendarView {
  const hourPx = dealtHourPx(options.hourPx);
  const zone = data.timeZone;
  const covered = new Set(data.covered);
  // The FIRST entry for an id wins, here and in the legend. A folder can list
  // one calendar twice, and `new Map` of the pairs would keep the last, so a
  // chip and its legend row could end up with two different names for one
  // calendar depending on which of them read which.
  const byId = new Map<string, ScreenCalendar>();
  for (const calendar of data.calendars) {
    if (!byId.has(calendar.id)) byId.set(calendar.id, calendar);
  }

  // A planned block goes through the SAME layout as the events of its day, so a
  // block and an event that overlap sit side by side instead of on top of each
  // other. Which of the two a laid out thing is cannot be read off its id (a
  // block and an event may share one), so the stand-ins are recognised by
  // identity, which `layoutDay` preserves.
  const standIns = planned.map(asEvent);
  const isPlanned = new Set<CalEvent>(standIns);
  const taskOf = new Map(standIns.map((event, index) => [event, planned[index].taskId ?? null]));
  const events = data.events.filter((event) => !event.allDay);

  // The window: 08:00, or the hour of the earliest wake when that is earlier,
  // to midnight. Never moved by an event or a block.
  const fromMinute =
    Math.floor(Math.min(CALENDAR_FROM_MINUTE, data.dayWindow.fromMinute) / MINUTES_PER_HOUR) *
    MINUTES_PER_HOUR;
  const toMinute = CALENDAR_TO_MINUTE;
  const span = toMinute - fromMinute;
  const window = { fromMinute, toMinute, span };

  // A block wholly outside the window is not drawn, and it is taken out BEFORE
  // the columns are dealt: left in, it would still take a column from an event
  // it is never drawn beside. An event is never taken out.
  const placed = new Map<DateKey, DrawnPlaced[]>();
  for (const date of data.week) {
    const items = covered.has(date) ? layoutDay([...events, ...standIns], date, zone).timed : [];
    placed.set(
      date,
      packDrawn(
        items.filter(
          (item) =>
            !isPlanned.has(item.event) ||
            (item.endMinute > fromMinute && item.startMinute < toMinute),
        ),
        window,
        hourPx,
      ),
    );
  }

  // An all day event on no covered day is left out before the rows are stacked,
  // not after: dropping a span afterwards would leave an empty row behind it.
  // What is left is then cut to the covered days it touches (`clipToCovered`).
  const spans = clipToCovered(
    layoutAllDay(
      data.events.filter(
        (event) => event.allDay && touchesCovered(event, data.week, covered, zone),
      ),
      data.week,
    ),
    data.week,
    covered,
  );

  const { today } = data;
  const todayIndex = data.week.indexOf(today);
  // Three days, all of them in the week: on a Saturday or a Sunday, starting at
  // today would run off its end and show two days, then one.
  const nearFrom =
    todayIndex === -1 ? 0 : Math.min(todayIndex, data.week.length - NEAR_DAYS);

  const titlesByIndex = allDayTitles(spans, data.week.length);
  const days: CalendarDayView[] = data.week.map((date, index) => ({
    date,
    ...dayNames(date),
    isToday: date === today,
    covered: covered.has(date),
    near: index >= nearFrom && index < nearFrom + NEAR_DAYS,
    chips: (placed.get(date) ?? []).map((item) =>
      chipOf(item, isPlanned.has(item.event), byId, window, zone, taskOf.get(item.event) ?? null),
    ),
    // No guard for an uncovered day: the spans were cut to the covered days
    // above, so a title can only reach a day the source speaks for.
    allDay: titlesByIndex[index],
  }));

  return {
    weekLabel: weekLabel(data.week),
    nearLabel: weekLabel(days.filter((day) => day.near).map((day) => day.date)),
    days,
    allDay: spans.map((item) => ({
      id: item.id,
      eventId: item.event.id,
      title: item.event.title,
      calendarId: item.event.calendarId,
      color: byId.get(item.event.calendarId)?.color ?? null,
      firstIndex: item.firstIndex,
      lastIndex: item.lastIndex,
      row: item.row,
      continuesBefore: item.continuesBefore,
      continuesAfter: item.continuesAfter,
    })),
    allDayRows: spans.reduce((rows, span) => Math.max(rows, span.row + 1), 0),
    fromMinute,
    toMinute,
    hours: hourLines(fromMinute, toMinute),
    nowTop:
      todayIndex !== -1 && covered.has(today)
        ? nowTopOf(data.now, today, window, zone)
        : null,
    nowLabel: maybeInstantMs(data.now) === null ? "" : clockLabel(data.now, zone),
    legend: legendOf(drawnCalendarIds(data.week, placed, isPlanned, spans), data.calendars),
    // A day the source cannot speak for says so itself and is not counted here:
    // "nothing on this week" has to mean the week, not the part of it that
    // happens to be in the folder.
    //
    // It is a statement about the CALENDAR, so the blocks the app planned for
    // itself are not counted either: they are on the screen in their own right,
    // and a day holding one and no event still has nothing on its calendar.
    empty:
      covered.size > 0 &&
      spans.length === 0 &&
      days.every((day) => day.chips.every((chip) => chip.kind === "planned")),
    prevWeek: data.prevWeek,
    nextWeek: data.nextWeek,
    thisWeek: data.thisWeek,
  };
}

/** A placed all day span after it has been cut to the days the source covers. */
interface ClippedSpan extends AllDayPlaced {
  /**
   * The event's own id, or that id and the day the piece starts on when one
   * event was cut into several. The pane draws these as rows of one list and
   * needs a key per row; a cut event would otherwise give two rows one id.
   */
  id: string;
}

/**
 * Each span cut to the covered days it touches.
 *
 * A span drawn across a column that reads "Not in this copy" claims the event
 * covers a day the source has no answer for. So the run is cut: where an
 * uncovered day interrupts it the span becomes two, each flagged as continuing
 * on the side it was cut, which is the same flag the pane already draws for a
 * span that runs past the edge of the week.
 *
 * The rows are kept as `layoutAllDay` assigned them. Two pieces of one span
 * cannot collide (there is an uncovered day between them), and no row is left
 * empty, because an event that touches no covered day at all was dropped before
 * the rows were stacked.
 */
function clipToCovered(
  spans: readonly AllDayPlaced[],
  week: readonly DateKey[],
  covered: Set<DateKey>,
): ClippedSpan[] {
  const out: ClippedSpan[] = [];
  for (const span of spans) {
    const pieces: Array<{ firstIndex: number; lastIndex: number }> = [];
    let open: { firstIndex: number; lastIndex: number } | null = null;
    for (let index = span.firstIndex; index <= span.lastIndex; index += 1) {
      const date = week[index];
      if (date !== undefined && covered.has(date)) {
        if (open === null) open = { firstIndex: index, lastIndex: index };
        else open.lastIndex = index;
      } else if (open !== null) {
        pieces.push(open);
        open = null;
      }
    }
    if (open !== null) pieces.push(open);

    for (const piece of pieces) {
      out.push({
        ...span,
        ...piece,
        id: pieces.length === 1 ? span.event.id : `${span.event.id}#${piece.firstIndex}`,
        continuesBefore: span.continuesBefore || piece.firstIndex > span.firstIndex,
        continuesAfter: span.continuesAfter || piece.lastIndex < span.lastIndex,
      });
    }
  }
  return out;
}

/**
 * Does this all day event cover a day the source can speak for?
 *
 * Judged on the days INSIDE the week, because a term long event covers plenty of
 * days this week is not showing.
 */
function touchesCovered(
  event: CalEvent,
  week: readonly DateKey[],
  covered: Set<DateKey>,
  timeZone: string,
): boolean {
  const days = eventDays(event, timeZone);
  if (days === null) return false;
  return week.some(
    (date) =>
      covered.has(date) && dayDiff(days[0], date) >= 0 && dayDiff(date, days[1]) >= 0,
  );
}

/**
 * "Tuesday 10 November", "Tue" and "10", all three taken off the one label.
 *
 * Read out of `dayLabel` rather than written again, because the weekday and
 * month names live in format.ts for a reason: no Intl long format anywhere on
 * these screens, since Node and the browser punctuate them differently and
 * these screens render in both. Two copies of the list is how one of them ends
 * up wrong.
 */
function dayNames(date: DateKey): { label: string; weekday: string; dayNumber: string } {
  const label = dayLabel(date);
  const [weekday, dayNumber] = label.split(" ");
  return { label, weekday: weekday.slice(0, 3), dayNumber };
}

/** The all day titles of each day index, in the order the rows stack. */
function allDayTitles(spans: readonly AllDayPlaced[], days: number): string[][] {
  const titles: string[][] = Array.from({ length: days }, () => []);
  for (const span of spans) {
    for (let index = span.firstIndex; index <= span.lastIndex; index += 1) {
      titles[index]?.push(span.event.title);
    }
  }
  return titles;
}

/**
 * A laid out thing with its overlap columns dealt again on its drawn height.
 *
 * `drawnStart` and `drawnEnd` are minutes of the day, inside the window: the
 * stretch of the grid the chip can cover at the hour height it is dealt on,
 * once it has been cut to the window and given `chipFloorMinutes` (48 at the
 * thinnest hour). A chip the stylesheet may lift to fit at the bottom of the
 * window (one starting within `chipLiftMinutes` of it) has its stretch lifted
 * with it.
 */
interface DrawnPlaced extends TimedPlaced {
  drawnStart: number;
  drawnEnd: number;
}

/**
 * The day's overlap columns, dealt on what is DRAWN rather than on the times.
 *
 * The same greedy deal as `layoutDay` (start order, the longer first, then the
 * id), on the drawn stretch instead of the laid out minutes. The engine's deal
 * is right about time; this one is right about pixels, and pixels are what can
 * paint over each other. Two things that overlap in time also overlap here,
 * because a drawn stretch is never shorter than the time it stands for inside
 * the window.
 */
export function packDrawn(
  items: readonly TimedPlaced[],
  window: { fromMinute: number; toMinute: number },
  hourPx: number = HOUR_MIN_PX,
): DrawnPlaced[] {
  const floor = chipFloorMinutes(hourPx);
  const lift = chipLiftMinutes(hourPx);
  const drawn = items.map((item) => {
    let start = Math.min(Math.max(item.startMinute, window.fromMinute), window.toMinute);
    // Near the bottom the stylesheet lifts the chip to fit; so does its stretch.
    if (start > window.toMinute - lift) {
      start = Math.max(window.fromMinute, window.toMinute - lift);
    }
    const end = Math.min(
      window.toMinute,
      Math.max(Math.min(item.endMinute, window.toMinute), start + floor),
    );
    return { ...item, drawnStart: start, drawnEnd: end };
  });

  drawn.sort(
    (a, b) =>
      a.drawnStart - b.drawnStart ||
      b.drawnEnd - b.drawnStart - (a.drawnEnd - a.drawnStart) ||
      a.startMinute - b.startMinute ||
      (a.event.id < b.event.id ? -1 : a.event.id > b.event.id ? 1 : 0),
  );

  const out: DrawnPlaced[] = [];
  let cluster: DrawnPlaced[] = [];
  let columns: number[] = [];
  let clusterEnd = Number.NEGATIVE_INFINITY;
  const close = () => {
    for (const item of cluster) item.columnCount = columns.length;
    out.push(...cluster);
    cluster = [];
    columns = [];
    clusterEnd = Number.NEGATIVE_INFINITY;
  };
  for (const item of drawn) {
    if (item.drawnStart >= clusterEnd) close();
    let column = columns.findIndex((end) => end <= item.drawnStart);
    if (column === -1) {
      column = columns.length;
      columns.push(item.drawnEnd);
    } else {
      columns[column] = item.drawnEnd;
    }
    const placedItem = { ...item, column, columnCount: 1 };
    cluster.push(placedItem);
    clusterEnd = Math.max(clusterEnd, item.drawnEnd);
  }
  close();
  // Start order for the list a screen reader walks, as the engine gives it.
  out.sort(
    (a, b) =>
      a.startMinute - b.startMinute ||
      b.endMinute - b.startMinute - (a.endMinute - a.startMinute) ||
      (a.event.id < b.event.id ? -1 : a.event.id > b.event.id ? 1 : 0),
  );
  return out;
}

/** The task behind an event of TASKS_CALENDAR: its id is the engine's `task:` and the task's own. */
function taskIdOf(eventId: string): string | null {
  return eventId.startsWith(PLANNED_TASK_PREFIX) ? eventId.slice(PLANNED_TASK_PREFIX.length) : null;
}

/**
 * One laid out thing as a chip, cut to the window.
 *
 * A cut edge is flagged as running on past it, which is the same square edge
 * the pane already draws for something that runs past midnight. A thing wholly
 * before the window is cut to nothing at its top edge: the stylesheet still
 * draws it CHIP_MIN_PX tall, square at the top, and its words keep its own
 * times.
 */
function chipOf(
  item: DrawnPlaced,
  planned: boolean,
  byId: Map<string, ScreenCalendar>,
  window: { fromMinute: number; toMinute: number; span: number },
  timeZone: string,
  taskId: string | null,
): CalendarChip {
  const { event } = item;
  const calendar = planned ? undefined : byId.get(event.calendarId);
  const start = Math.min(Math.max(item.startMinute, window.fromMinute), window.toMinute);
  const end = Math.max(Math.min(item.endMinute, window.toMinute), start);
  const top = Math.min(1, Math.max(0, (start - window.fromMinute) / window.span));
  return {
    id: event.id,
    kind: planned ? "planned" : "event",
    title: event.title,
    // The event's own times, not the minutes it was clipped to: what a chip says
    // is when the thing happens, even where the grid had to cut it off.
    time: timeRangeLabel(event.start, event.end, timeZone),
    calendar: planned ? null : (calendar?.label ?? UNKNOWN_CALENDAR),
    calendarId: planned ? null : event.calendarId,
    taskId: event.calendarId === TASKS_CALENDAR ? taskIdOf(event.id) : taskId,
    color: planned ? null : (calendar?.color ?? null),
    location: event.location,
    top,
    // The time it covers inside the window. The stylesheet never draws it under
    // CHIP_MIN_PX, and the columns above were dealt with that in mind.
    height: Math.min((end - start) / window.span, 1 - top),
    column: item.column,
    columnCount: item.columnCount,
    continuesBefore: item.continuesBefore || item.startMinute < window.fromMinute,
    // The window always ends at midnight, where the engine already says what
    // runs on. A laid out end past it is only the fifteen minute floor on a
    // thing at 23:50 or later, which does NOT run on, so it is not read here.
    continuesAfter: item.continuesAfter,
    recurring: event.recurring,
  };
}

/**
 * One line per hour of the window, the last of them at the hour the window's
 * final row BEGINS: a line at the very bottom edge would be the frame.
 *
 * The hours are counted from the top of the day rather than wrapped, so a window
 * widened past midnight ends "23:00", "24:00" rather than printing 00:00 twice.
 */
function hourLines(
  fromMinute: number,
  toMinute: number,
): Array<{ label: string; top: number }> {
  const lines: Array<{ label: string; top: number }> = [];
  const span = toMinute - fromMinute;
  for (let minute = fromMinute; minute < toMinute; minute += MINUTES_PER_HOUR) {
    const hour = Math.floor(minute / MINUTES_PER_HOUR);
    lines.push({
      label: `${String(hour).padStart(2, "0")}:00`,
      top: (minute - fromMinute) / span,
    });
  }
  return lines;
}

/**
 * Where now sits in today's column, or null when it is not on this screen.
 *
 * Only when the instant falls ON the day marked today. After midnight and before
 * lights out the day still being lived is marked today, and its column has no
 * place for 00:30 of the next morning: a line drawn there would put now on the
 * wrong day. (Whether the calendar's day should run past midnight is an open
 * question, so nothing here pretends it does.)
 */
function nowTopOf(
  now: Instant,
  today: DateKey,
  window: { fromMinute: number; span: number },
  timeZone: string,
): number | null {
  const ms = maybeInstantMs(now);
  if (ms === null || zonedDateKey(ms, timeZone) !== today) return null;
  const minute = zonedClockMinutes(ms, timeZone);
  if (minute < window.fromMinute || minute > window.fromMinute + window.span) return null;
  return (minute - window.fromMinute) / window.span;
}

/**
 * The calendars of everything actually DRAWN on this week, in the order their
 * first event appears.
 *
 * Taken from what was laid out rather than from `data.events`, so a calendar
 * whose only event this week falls on a day the source cannot speak for is not
 * listed as being on the week. A planned block belongs to no calendar, so its
 * stand-in's marker never gets this far.
 */
function drawnCalendarIds(
  week: readonly DateKey[],
  placed: Map<DateKey, TimedPlaced[]>,
  isPlanned: Set<CalEvent>,
  spans: readonly AllDayPlaced[],
): string[] {
  const seen = new Set<string>();
  const order: string[] = [];
  const note = (calendarId: string) => {
    if (seen.has(calendarId)) return;
    seen.add(calendarId);
    order.push(calendarId);
  };

  for (const date of week) {
    for (const item of placed.get(date) ?? []) {
      if (!isPlanned.has(item.event)) note(item.event.calendarId);
    }
  }
  for (const span of spans) note(span.event.calendarId);
  return order;
}

/**
 * The legend: the known calendars in the DATA's order, then the ones the data
 * does not know in the order they first appear, each named plainly and with no
 * colour. An event on a calendar nothing knows keeps its place either way.
 */
function legendOf(
  drawn: readonly string[],
  calendars: readonly ScreenCalendar[],
): CalendarView["legend"] {
  const known = new Set(calendars.map((calendar) => calendar.id));
  const listed = new Set<string>();
  return [
    ...calendars
      .filter((calendar) => {
        // One row per calendar, by its first entry: a folder can list one twice.
        if (!drawn.includes(calendar.id) || listed.has(calendar.id)) return false;
        listed.add(calendar.id);
        return true;
      })
      .map(({ id, label, color }) => ({ id, label, color })),
    ...drawn
      .filter((id) => !known.has(id))
      .map((id) => ({ id, label: UNKNOWN_CALENDAR, color: null })),
  ];
}
