// Every sentence the live desk says about itself: where the data is from, what
// is not saved, and which part could not be read. Fixed words, so nothing out of
// a row or an error can reach the screen through them.

import type { Missing } from "./part";

export const LIVE_COPY = {
  /** The day's notice. `{time}` is when the account was read. */
  notice: "Read from your account at {time}. Start, Done and Not today are not saved yet.",
  settings: "Your time zone could not be read just now, so times are in UTC.",
  /** The same failure on a device that said which zone it is in. */
  settingsButZone: "Your settings could not be read just now, so the day runs on the usual hours and a task's time may be off.",
  /** The column's own default, and the only sign that nobody ever chose one. */
  zoneUnset: "Times are in UTC. Choose your time zone in the old app's Settings.",
  rules: "Your day rules could not be read just now, so the usual ones are used.",
  groups: "Your task groups could not be read just now.",
  tasks: { failed: "Your tasks could not be read just now.", late: "Your tasks did not load in time." },
  tasksCut: "You have more than {count} open tasks. Only the first {count} are here.",
  done: "What you finished lately could not be read just now.",
  calendar: {
    failed: "Your calendar could not be read just now, so the day does not know your events.",
    late: "Your calendar did not answer in time, so the day does not know your events.",
    off: "Google Calendar needs you to sign out and in again. Until then the day does not know your events.",
  },
  money: { failed: "Your money could not be read just now.", late: "Your money did not load in time." },
  forecast: "The money forecast could not be worked out just now.",
  shifts: "Your work calendar could not be read, so pay by the hour is missing from the forecast.",
  mind: { failed: "Your Mind could not be read just now.", late: "Your Mind did not load in time." },
  /** Google answered for some calendars and not for all. */
  calendarPart: "One of your Google calendars could not be read just now, so an event may be missing here.",
  feeds: { calendar: "Calendar", tasks: "Tasks", money: "Money", vault: "Notes" },
} as const;

/** The sentence for a part that failed one way or was late. */
export function missingLine(copy: { failed: string; late: string; off?: string }, why: Missing): string {
  if (why === "late") return copy.late;
  if (why === "calendar-off" && copy.off !== undefined) return copy.off;
  return copy.failed;
}
