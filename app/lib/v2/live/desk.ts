import "server-only";

// The whole desk, from the signed-in account's own data.
//
// READ ONLY. Nothing here writes, and nothing a pane does is saved from it: the
// day's notice says so. The plan is made as the page is drawn, by the same
// composition the snapshot uses (../compose/day.ts), because the engine's own
// tables are empty until the engine is switched on.
//
// EACH PART FAILS ALONE. Tasks, calendar, history, money and the Mind are read
// side by side, each with its own limit (./part.ts). One that fails leaves a
// sentence in `notes`, which the desk shows once, and in `trouble`, which its
// panes show instead of an empty list: "nothing past its date" must never be
// what a refused read looks like. So this never throws for a failed read.
//
// THE CALENDAR FAILS CLOSED. With it, or the income list, unread, a weekly cap
// counts as used up (`capUnknown`), as the engine has it.
//
// NOTHING IS KEPT HERE between requests: what one account reads is built, sent to
// it and dropped. One thing below this file is kept: the words of a vault's
// notes, in the server's fetch cache (app/lib/brain), as for /brain. An entry
// there answers only a request made with the same account's own key.

import { composeDay, plannedDate } from "../compose/day";
import { composeQuests } from "../compose/quests";
import { groupIdsOf } from "../compose/rows";
import { withTimedTasks } from "../compose/timed";
import { wholeSecond } from "../engine/tick";
import { compareText, planningDate } from "../plan/day";
import type { FeedStatus, Instant } from "../types";
import type { DeskScreenData, DeskTrouble } from "../view/desk-data";
import { clockLabel } from "../view/format";
import type { TodayScreenData } from "../view/screen-data";
import type { Viewer } from "../viewer";
import { mindAccount } from "./account";
import { calendarScreen, onReadCalendars, readCalendar } from "./calendar";
import { loadLiveMind } from "./mind";
import { readMoney } from "./money";
import { OLD_APP_NOTES, loadOldAppParts } from "./old-app";
import { PART_LIMIT_MS, part, valueOr, type Part, type PartLimits } from "./part";
import {
  MAX_OPEN_TASKS,
  readDoneTasks,
  readGroups,
  readIncomeCalendars,
  readOpenTasks,
  readRulesDocument,
  readSettings,
} from "./rows";
import { liveRules } from "./rules";
import { LIVE_COPY, missingLine } from "./words";

const DAY_MS = 86_400_000;
/** The history's 28 days, the 14 a `date` may reach back, and room for the zone. */
const DONE_SINCE_DAYS = 45;

/**
 * What the Mind's reader gives the vault: the key, the list of notes, then the
 * notes. Together less than `PART_LIMIT_MS.mind`, so a slow vault costs the Mind
 * its notes and never its groups.
 */
const VAULT_LIMITS = { treeMs: 4_500, notesMs: 4_000 };

/** One dot of the status line: the part was read just now, or it was not. */
function feed(name: string, read: Part<unknown>): FeedStatus {
  return read.ok
    ? { feed: name, state: "alive", lastGoodAt: read.readAt, cause: null }
    : { feed: name, state: "failing", lastGoodAt: null, cause: read.why };
}

export async function loadLiveDesk(
  viewer: Viewer,
  now: Instant,
  dateParam: string | null,
  weekParam: string | null,
  limits: PartLimits = PART_LIMIT_MS,
  /** The zone of the device that asked, checked (view/zone.ts), or null when it did not say. */
  device: string | null = null,
): Promise<DeskScreenData> {
  const at = wholeSecond(now);

  // Started together. Only the first three are needed to know which day it is.
  const reading = {
    settings: part("settings", at, limits.settings, () => readSettings(viewer)),
    rules: part("rules", at, limits.settings, () => readRulesDocument(viewer)),
    groups: part("groups", at, limits.settings, () => readGroups(viewer)),
    tasks: part("tasks", at, limits.rows, () => readOpenTasks(viewer)),
    income: part("income", at, limits.rows, () => readIncomeCalendars(viewer)),
    done: part("done", at, limits.rows, () =>
      readDoneTasks(viewer, new Date(Date.parse(at) - DONE_SINCE_DAYS * DAY_MS).toISOString()),
    ),
  };
  const [settings, stored, groups] = await Promise.all([reading.settings, reading.rules, reading.groups]);

  const groupRows = valueOr(groups, []);
  const { planner, document, zoneChosen, accountZone, taskZone } = liveRules(
    valueOr(settings, null),
    valueOr(stored, null),
    groupRows,
    device,
  );
  const zone = planner.timeZone;
  const date = plannedDate(at, planner, dateParam);
  const ask = { now: at, planner, date, weekParam };

  const [tasks, income, done, calendar, money, mind, oldApp] = await Promise.all([
    reading.tasks,
    reading.income,
    reading.done,
    part("calendar", at, limits.calendar, () => readCalendar(viewer, ask)),
    part("money", at, limits.money, () =>
      readMoney(viewer, {
        now: at,
        date,
        timeZone: zone,
        dailySpendEstimate: valueOr(settings, null)?.dailySpendEstimate ?? null,
        forecastMs: Math.max(1, limits.money - 500),
      }),
    ),
    // The tasks are the Mind's as well: it waits for them rather than asking again.
    reading.tasks.then((read) =>
      part("mind", at, limits.mind, () =>
        loadLiveMind(
          viewer,
          at,
          { here: zone, account: taskZone },
          { groups: groups.ok ? groups.value : null, tasks: read.ok ? read.value : null },
          VAULT_LIMITS,
        ),
      ),
    ),
    part("old app", at, limits.rows, () =>
      loadOldAppParts(viewer.client, viewer.userId, date, { here: zone, account: taskZone }),
    ),
  ]);

  const events = calendar.ok ? calendar.value.events : [];
  const partial = calendar.ok && calendar.value.partial;
  const taskRows = onReadCalendars(valueOr(tasks, []), events);
  const day = composeDay(
    {
      userId: viewer.userId,
      planner,
      taskZone,
      document,
      tasks: taskRows,
      groups: groupRows,
      events,
      capCalendarIds: new Set(valueOr(income, [])),
      capUnknown: !calendar.ok || partial || !income.ok,
    },
    at,
    date,
  );

  const trouble: DeskTrouble = {};
  if (!tasks.ok) trouble.tasks = missingLine(LIVE_COPY.tasks, tasks.why);
  if (!calendar.ok) trouble.calendar = missingLine(LIVE_COPY.calendar, calendar.why);
  if (!done.ok) trouble.done = LIVE_COPY.done;
  if (!money.ok) trouble.money = missingLine(LIVE_COPY.money, money.why);
  else if (money.value.forecastTrouble !== null) trouble.forecast = money.value.forecastTrouble;
  if (!mind.ok) trouble.mind = missingLine(LIVE_COPY.mind, mind.why);

  // Notes nobody connected are not a feed. Notes that did not answer are one
  // that is down, although the Mind itself came back without them.
  const vault: Part<unknown> | null = !mind.ok
    ? mind
    : mind.value.mind?.vault === "unread"
      ? { ok: false, why: "failed" }
      : mind.value.mind?.vaultReadAt != null
        ? mind
        : null;

  const today: TodayScreenData = {
    ...day,
    // What was finished lately is somebody's too: its event is still on the week.
    groupIds: { ...groupIdsOf(onReadCalendars(valueOr(done, []), events)), ...day.groupIds },
    // The energy question is answered on this page and not saved, so it is not
    // counted as something that waits: it would wait again on every visit.
    openAsks: [],
    feeds: [
      // Some of it came: it is down, and the time it was last seen is this one.
      partial ? { ...feed("calendar", calendar), state: "failing" } : feed("calendar", calendar),
      feed("tasks", tasks),
      feed("money", money),
      ...(vault === null ? [] : [feed("vault", vault)]),
    ],
    feedLabels: { ...day.feedLabels, ...LIVE_COPY.feeds },
    notice: LIVE_COPY.notice.replace("{time}", clockLabel(at, zone)),
    calendar: calendar.ok
      ? withTimedTasks(calendarScreen(ask, events, groupRows), taskRows, events, taskZone)
      : null,
    liveClock: true,
  };

  const lived = planningDate(at, planner);
  const notes = [
    !settings.ok
      ? device === null
        ? LIVE_COPY.settings
        : LIVE_COPY.settingsButZone
      : zoneChosen
        ? null
        : LIVE_COPY.zoneUnset,
    stored.ok ? null : LIVE_COPY.rules,
    groups.ok ? null : LIVE_COPY.groups,
    trouble.tasks,
    taskRows.length < MAX_OPEN_TASKS ? null : LIVE_COPY.tasksCut.replaceAll("{count}", String(MAX_OPEN_TASKS)),
    trouble.calendar,
    partial ? LIVE_COPY.calendarPart : null,
    trouble.done,
    trouble.money,
    ...(money.ok ? money.value.notes : []),
    trouble.mind,
    ...(mind.ok ? mind.value.notes : []),
    ...(oldApp.ok ? oldApp.value.notes : [OLD_APP_NOTES.routines, OLD_APP_NOTES.approvals]),
  ];

  return {
    account: mindAccount(viewer.userId),
    today,
    accountZone,
    // Without the open tasks there is nothing to rank, and an empty list would
    // say that nothing is open. A history that failed costs only itself.
    quests: tasks.ok
      ? composeQuests({
          today,
          rows: valueOr(done, []),
          lanes: document.lanes,
          groups: groupRows,
          through: compareText(lived, date) < 0 ? lived : date,
          complete: done.ok,
        })
      : null,
    money: money.ok ? money.value.money : null,
    mind: mind.ok ? mind.value.mind : null,
    routines: oldApp.ok ? oldApp.value.routines : null,
    approvals: oldApp.ok ? oldApp.value.approvals : null,
    notes: [...new Set(notes.filter((note): note is string => note != null))],
    trouble,
  };
}
