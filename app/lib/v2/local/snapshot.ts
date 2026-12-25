// The Today screen on a local snapshot of an account's own data: a read only
// folder of JSON files in, one TodayScreenData out. Nothing is written and
// nothing is saved back, which is what the notice on the screen says.
//
// IT IS THE SAME ENGINE, FED FROM A FOLDER, and the same composition the live
// source uses (../compose/day.ts). Candidates come from
// `tasksToCandidates` and the day's fixed things from `toFixedEvents`, the two
// functions the live tick uses, so what the owner looks at is his own data
// through the real planner rather than through a second implementation of it.
// The rules of the live read are kept as well: the calendar is narrowed to the
// planning day before the two are merged (an event elsewhere in the week must
// not take over a task's slot today), a task that became one of the day's fixed
// events is not offered again, and the week's capped hours count the union of
// the spans so two records of the same shift count once.
//
// WHAT A SNAPSHOT CANNOT KNOW is stated rather than guessed: there are no
// engine blocks, no answers and no feed runs in a folder, so `existing` is
// empty, the energy question is open and unanswered, `feeds` is empty, and
// `incomeHoursElsewhere` and `gymSessionsDone` are 0.

import { zonedDateKey } from "@/app/lib/snapshots/zoned-time";
import { composeDay, plannedDate } from "@/app/lib/v2/compose/day";
import { withTimedTasks } from "@/app/lib/v2/compose/timed";
import { wholeSecond } from "@/app/lib/v2/engine/tick";
import { planningDate } from "@/app/lib/v2/plan/day";
import type { DateKey, Instant } from "@/app/lib/v2/types";
import { clockLabel, dayLabel } from "@/app/lib/v2/view/format";
import type { CalendarScreenData, TodayScreenData } from "@/app/lib/v2/view/screen-data";

import { localCalendarFrom, type FolderSoFar } from "./calendar";

import {
  LocalSnapshotError,
  readCalendarEvents,
  readGroupRows,
  readIncomeCalendarIds,
  readRules,
  readSnapshotMeta,
  readTaskRows,
  type SnapshotMeta,
} from "./files";

export { LocalSnapshotError, SNAPSHOT_FILES } from "./files";

/**
 * The folder when local mode is allowed, else null. Pure: it reads two
 * variables and touches no disk, so the gate itself is testable.
 *
 * The path has to be absolute, for the same reason the file names are literals:
 * a relative path would be resolved against whatever the working directory of
 * the server happens to be. Both spellings of absolute are taken, because this
 * is written on Windows and deployed on Linux.
 */
export function localSnapshotDir(env: {
  V2_LOCAL_SNAPSHOT?: string;
  VERCEL_ENV?: string;
}): string | null {
  if (env.VERCEL_ENV === "production") return null;
  const dir = (env.V2_LOCAL_SNAPSHOT ?? "").trim();
  if (dir.length === 0) return null;
  const absolute = dir.startsWith("/") || /^[A-Za-z]:[\\/]/.test(dir) || dir.startsWith("\\\\");
  return absolute ? dir : null;
}

/** What the notice adds when the folder holds no calendar file at all. */
const NO_CALENDAR = "Calendar not included.";

/**
 * One sentence: what this data is, and that nothing is saved. Then, when the
 * calendar is not on the screen, one more saying why: `calendarNote` is either
 * NO_CALENDAR or the message of the file that could not be read, which names the
 * file and never a value out of it (see LocalSnapshotError).
 *
 * Both pages build their notice here, so they cannot come to describe the same
 * folder in two different ways.
 */
function noticeFor(meta: SnapshotMeta, calendarNote: string | null): string {
  const day = dayLabel(zonedDateKey(Date.parse(meta.takenAt), meta.timeZone));
  const when = `${day} ${clockLabel(meta.takenAt, meta.timeZone)}`;
  const notice = `Your data as of ${when}. A local copy: nothing you tap is saved.`;
  return calendarNote === null ? notice : `${notice} ${calendarNote}`;
}

/**
 * The screen's data, from the folder. `now` is the caller's clock and is
 * floored to the whole second here, because sub-second precision is poison
 * downstream (see `wholeSecond`).
 *
 * `weekParam` is the calendar's own `week` parameter. The calendar shows that
 * week when it is one the folder can speak for, and otherwise the week of the
 * PLANNED day, which the `date` parameter may have moved: a calendar showing a
 * different week from the day next to it is worse than no calendar.
 *
 * Every file is read once. The calendar beside the day is built from the same
 * reads, and only `calendars.json` is the calendar's own.
 *
 * Throws only `LocalSnapshotError`, for a file that is missing or malformed.
 * One file is the exception: `calendars.json` is optional and the day never
 * reads it, so a bad one costs the day nothing. The day renders with no
 * calendar and its notice names the file.
 */
export async function loadLocalToday(
  dir: string,
  now: Instant,
  dateParam: string | null,
  weekParam: string | null = null,
): Promise<TodayScreenData> {
  const meta = await readSnapshotMeta(dir);
  // The snapshot's zone wins over anything in the rules document, and the
  // planner's rules are built in the one spelling where the two cannot
  // disagree, so everything below reads the same clock.
  const { document, planner } = await readRules(dir, meta.timeZone);

  const [tasks, groups, incomeCalendarIds, calendarRows] = await Promise.all([
    readTaskRows(dir, meta.userId),
    readGroupRows(dir, meta.userId),
    readIncomeCalendarIds(dir, meta.userId),
    readCalendarEvents(dir),
  ]);

  const at = wholeSecond(now);
  const date = plannedDate(at, planner, dateParam);
  const day = composeDay(
    {
      userId: meta.userId,
      planner,
      document,
      tasks,
      groups,
      events: calendarRows ?? [],
      capCalendarIds: new Set([...meta.capCalendarIds, ...incomeCalendarIds]),
    },
    at,
    date,
  );

  const beside =
    calendarRows === null
      ? { calendar: null, note: NO_CALENDAR }
      : await calendarBeside(
          dir,
          { meta, planner, groups, rows: calendarRows },
          at,
          date,
          weekParam,
        );

  return {
    ...day,
    feeds: [],
    notice: noticeFor(meta, beside.note),
    calendar: beside.calendar === null ? null : withTimedTasks(beside.calendar, tasks, calendarRows ?? []),
    // `now` is the caller's clock, and every page that reads a folder hands it
    // the real one, so the day's clock label keeps running.
    liveClock: true,
  };
}

/**
 * The week beside the day, from the same reads and the same clock, with the
 * PLANNED day as the day it wants (see `localCalendarFrom`).
 *
 * The one place a bad file does not take the day down: what can fail here is
 * `calendars.json`, which the day never reads. It comes back as the sentence the
 * notice adds instead, which is the error's own message: a literal file name
 * and a fixed phrase. Anything else still throws.
 */
async function calendarBeside(
  dir: string,
  read: FolderSoFar,
  at: Instant,
  date: DateKey,
  weekParam: string | null,
): Promise<{ calendar: CalendarScreenData | null; note: string | null }> {
  try {
    return { calendar: await localCalendarFrom(dir, read, at, date, weekParam), note: null };
  } catch (error) {
    if (error instanceof LocalSnapshotError) return { calendar: null, note: error.message };
    throw error;
  }
}

/** What the Week page shows: the week, and the same notice Today gives. */
export interface LocalWeek {
  /** null when the folder holds no calendar file, which the page says in words. */
  calendar: CalendarScreenData | null;
  notice: string;
}

/**
 * The Week page's data, from the folder: one week of calendar and the notice.
 *
 * The day marked today is the PLANNING date for `now`, the same day the Today
 * screen plans for the same request, so the two pages agree on the column.
 *
 * Unlike Today, a bad calendar file is the page's error: the calendar is all
 * this page has to show. Throws only `LocalSnapshotError`.
 */
export async function loadLocalWeek(
  dir: string,
  now: Instant,
  weekParam: string | null,
): Promise<LocalWeek> {
  const meta = await readSnapshotMeta(dir);
  const rows = await readCalendarEvents(dir);
  if (rows === null) return { calendar: null, notice: noticeFor(meta, NO_CALENDAR) };

  // The snapshot's zone wins over anything in the rules document, built in the
  // one spelling where the two cannot disagree, exactly as the day is built.
  const { planner } = await readRules(dir, meta.timeZone);
  const groups = await readGroupRows(dir, meta.userId);
  const at = wholeSecond(now);
  const calendar = await localCalendarFrom(
    dir,
    { meta, planner, groups, rows },
    at,
    planningDate(at, planner),
    weekParam,
  );
  return { calendar, notice: noticeFor(meta, null) };
}
