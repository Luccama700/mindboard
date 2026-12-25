// The open tasks that have a time of their own, on the week the calendar shows.
//
// AN HOUR WITH A TASK IN IT IS NOT A FREE HOUR. The old app's week draws these
// beside Google's events, so a calendar made of the events alone shows a taken
// hour as empty.
//
// BY THE DAY'S OWN RULE. `toFixedEvents` decides which tasks have an hour and
// where, as it does for the day's line: a task pushed to Google whose event was
// read is that event and is not drawn beside it.
//
// Pure, like ./day.ts.

import { toFixedEvents, type EngineCalendarEvent, type EngineTaskRow } from "@/app/lib/v2/engine/sources";
import { dayDiff } from "@/app/lib/v2/plan/day";
import type { CalEvent } from "@/app/lib/v2/calendar/types";
import { CALENDAR_COPY, TASKS_CALENDAR, eventDays } from "@/app/lib/v2/view/calendar";
import type { CalendarScreenData } from "@/app/lib/v2/view/screen-data";

/** The week with its timed tasks on it. `events` is everything that was read, whichever week it is in. */
export function withTimedTasks(
  calendar: CalendarScreenData,
  tasks: EngineTaskRow[],
  events: readonly EngineCalendarEvent[],
  /** The zone the tasks' own times were written in, when it is not the calendar's. */
  taskZone: string = calendar.timeZone,
): CalendarScreenData {
  const { timeZone, week } = calendar;
  const timed = toFixedEvents([...events], tasks, new Set(), timeZone, taskZone)
    .filter((event) => event.source === "task")
    .map((event): CalEvent => ({
      id: event.id,
      calendarId: TASKS_CALENDAR,
      title: event.title,
      allDay: false,
      start: event.start,
      end: event.end,
      location: null,
      etag: null,
      editable: false,
      recurring: false,
    }))
    .filter((event) => {
      const days = eventDays(event, timeZone);
      return days !== null && dayDiff(days[0], week[week.length - 1]) >= 0 && dayDiff(week[0], days[1]) >= 0;
    });
  if (timed.length === 0) return calendar;
  return {
    ...calendar,
    calendars: [...calendar.calendars, { id: TASKS_CALENDAR, label: CALENDAR_COPY.tasks, color: null, writable: false }],
    events: [...calendar.events, ...timed],
  };
}
