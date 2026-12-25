// @vitest-environment node
// The live desk's reader: the signed-in account's own rows in, one desk out.
//
// Everything here runs on a fake database and a fake Google, with invented
// people. What is pinned: that it is the same day the snapshot folder makes of
// the same rows; that each part fails alone and says so; that nothing is
// written; that every question carries the id the session check returned; and
// that no error's own words, and no other account's row, can reach the desk.

import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import type { SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeEach, describe, expect, test, vi } from "vitest";

const google = vi.hoisted(() => ({
  events: [] as unknown[],
  asked: [] as Array<{ userId: string; timeMin: string; timeMax: string }>,
  fail: null as null | "off" | "broken" | "never",
  shiftsFail: false,
  skips: false,
}));
vi.mock("@/utils/google/calendar", () => {
  class GoogleCalendarConnectionError extends Error {
    code = "invalid_grant";
  }
  return {
    GoogleCalendarConnectionError,
    listEvents: async (userId: string, window: { timeMin: string; timeMax: string }, onSkipped?: () => void) => {
      if (google.skips) onSkipped?.();
      google.asked.push({ userId, ...window });
      if (google.fail === "never") return new Promise(() => {});
      if (google.fail === "off") throw new GoogleCalendarConnectionError("token for ana@example.com refused");
      if (google.fail === "broken") throw new Error("secret words from google");
      const from = Date.parse(window.timeMin);
      const to = Date.parse(window.timeMax);
      return (google.events as Array<{ start: string; end: string }>).filter(
        (event) => Date.parse(event.start) < to && Date.parse(event.end) > from,
      );
    },
    listEventsForCalendar: async () => {
      if (google.shiftsFail) throw new Error("secret words from google");
      return [];
    },
  };
});

const mindStub = vi.hoisted(() => ({
  calls: [] as unknown[][],
  answer: (async () => ({ mind: null, notes: [] })) as (...args: unknown[]) => Promise<unknown>,
}));
vi.mock("@/app/lib/v2/live/mind", () => ({
  loadLiveMind: (...args: unknown[]) => {
    mindStub.calls.push(args);
    return mindStub.answer(...args);
  },
}));

import { loadLiveDesk } from "@/app/lib/v2/live/desk";
import { scheduleWords } from "@/app/lib/v2/live/money";
import { PART_LIMIT_MS, type PartLimits } from "@/app/lib/v2/live/part";
import { liveRules } from "@/app/lib/v2/live/rules";
import { steadyZone } from "@/app/lib/v2/view/zone";
import { LIVE_COPY } from "@/app/lib/v2/live/words";
import { loadLocalDesk } from "@/app/lib/v2/local/desk";
import { mindGroups } from "@/app/lib/v2/mind/live";
import { dayWindow, planReference, planningDate } from "@/app/lib/v2/plan/day";
import { planDay } from "@/app/lib/v2/plan/planner";
import { CALENDAR_COPY, TASKS_CALENDAR, buildCalendarView } from "@/app/lib/v2/view/calendar";
import type { DeskScreenData } from "@/app/lib/v2/view/desk-data";
import { buildComingView, buildForecastView } from "@/app/lib/v2/view/money";
import { buildQuestsView } from "@/app/lib/v2/view/quests";
import { buildTodayView } from "@/app/lib/v2/view/today";
import type { Viewer } from "@/app/lib/v2/viewer";

const ME = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const ZONE = "America/Sao_Paulo";
/** A Wednesday, 10:20 in the zone. */
const DAY = "2026-04-15";
const NOW = "2026-04-15T10:20:00.500-03:00";

type Row = Record<string, unknown>;
type Tables = Record<string, Row[]>;

const RULES = {
  planner: {
    wakeByWeekday: ["07:30", "07:30", "07:30", "07:30", "07:30", "07:30", "07:30"],
    lightsOut: "23:30",
    noFocusBefore: "08:30",
    weeklyHourCap: 24,
  },
  lanes: [{ key: "school", label: "School", color: "#7F6BFF", groupIds: ["g-school"], hardDates: true }],
  feedLabels: {},
};

const task = (id: string, over: Row = {}): Row => ({
  id,
  user_id: ME,
  title: `Task ${id}`,
  group_id: null,
  due_date: null,
  due_time: null,
  status: "todo",
  estimated_minutes: null,
  duration_min: null,
  gcal_event_id: null,
  gcal_calendar_id: null,
  completed_at: null,
  ...over,
});

const event = (id: string, calendarId: string, start: string, end: string, over: Row = {}): Row => ({
  id: `${calendarId}:${id}`,
  eventId: id,
  summary: `Event ${id}`,
  start,
  end,
  allDay: false,
  startTimeZone: null,
  endTimeZone: null,
  calendarId,
  calendarSummary: `Google's name for ${calendarId}`,
  calendarColor: "#6d8fe8",
  writable: true,
  location: null,
  description: null,
  ...over,
});

function tables(): Tables {
  return {
    user_settings: [
      { user_id: ME, timezone: ZONE, wake_start_hour: 7, wake_end_hour: 23, daily_spend_estimate: 30, shopping_day: null },
      { user_id: OTHER, timezone: "Asia/Tokyo", wake_start_hour: 1, wake_end_hour: 2, daily_spend_estimate: 999, shopping_day: null },
    ],
    v2_rules: [],
    groups: [
      { id: "g-school", user_id: ME, name: "Seminar", color: "#ff8800", archived: false, google_calendar_id: "cal-school", created_at: "2026-02-01T00:00:00Z" },
      { id: "g-old", user_id: ME, name: "Old choir", color: "#123456", archived: true, google_calendar_id: null, created_at: "2026-01-01T00:00:00Z" },
      { id: "g-other", user_id: OTHER, name: "Somebody else's", color: "#000000", archived: false, google_calendar_id: "cal-school", created_at: "2026-03-01T00:00:00Z" },
    ],
    tasks: [
      task("essay", { group_id: "g-school", due_date: "2026-04-16", estimated_minutes: 50 }),
      task("bulb"),
      task("late", { due_date: "2026-04-10" }),
      task("call", { due_date: DAY, due_time: "15:00:00", duration_min: 30 }),
      task("pushed", { due_date: DAY, due_time: "12:00", duration_min: 45, gcal_event_id: "p1", gcal_calendar_id: "cal-school" }),
      task("read", { group_id: "g-school", status: "done", completed_at: "2026-04-14T18:00:00+00:00" }),
      task("ancient", { status: "done", completed_at: "2025-12-01T18:00:00+00:00" }),
      task("not-mine", { user_id: OTHER, title: "Somebody else's task" }),
    ],
    income_sources: [
      { id: "i-1", user_id: ME, name: "Library", calendar_id: "cal-work", hourly_wage: 20, tax_rate: 0, pay_frequency: null, anchor_payday: null, period_start: null, period_end: null, fixed_amount: null, fixed_day: null, archived: false, created_at: "2026-01-01T00:00:00Z" },
      { id: "i-2", user_id: ME, name: "Grant", calendar_id: null, hourly_wage: 0, tax_rate: 0, pay_frequency: null, anchor_payday: null, period_start: null, period_end: null, fixed_amount: 500, fixed_day: 20, archived: false, created_at: "2026-01-02T00:00:00Z" },
    ],
    accounts: [
      { id: "a-1", user_id: ME, name: "Everyday", type: "checking", balance: "1200.50", currency: "BRL", archived: false, created_at: "2026-01-01T00:00:00Z" },
      { id: "a-x", user_id: OTHER, name: "Somebody else's", type: "checking", balance: 9_999_999, currency: "USD", archived: false, created_at: "2025-01-01T00:00:00Z" },
    ],
    recurring_expenses: [
      { id: "b-1", user_id: ME, name: "Phone", amount: 50, category_id: null, frequency: "monthly", day_of_month: 18, weekday: null, interval_days: null, start_date: "2026-01-18", archived: false, created_at: "2026-01-01T00:00:00Z" },
    ],
    balance_changes: [
      { id: "c-1", user_id: ME, occurred_at: "2026-04-14", direction: "out", amount: "12.5", note: "Bread", category_id: null, is_transfer: false, created_at: "2026-04-14T10:00:00Z", accounts: { name: "Everyday" }, spending_categories: [{ name: "Food" }] },
    ],
    spend_overrides: [],
    inventory_items: [],
    inventory_usages: [],
    recurring_tasks: [],
    recurring_task_completions: [],
    recurring_task_slots: [],
    ai_audit_log: [],
  };
}

interface Asked {
  table: string;
  select: string;
  user: unknown;
}

/** A database that filters as Postgres would, writes nothing, and refuses the tables it is told to. */
function fakeClient(rows: Tables, broken: Record<string, "error" | "never"> = {}) {
  const asked: Asked[] = [];
  const from = (table: string) => {
    if (!(table in rows)) throw new Error(`the desk asked for ${table}`);
    const ask: Asked = { table, select: "", user: undefined };
    asked.push(ask);
    let left = [...rows[table]];
    const at = (row: Row, column: string) => row[column] as string;
    const chain: Record<string, unknown> = {
      select: (list: string) => {
        ask.select = list;
        return chain;
      },
      eq: (column: string, value: unknown) => {
        if (column === "user_id") ask.user = value;
        left = left.filter((row) => row[column] === value);
        return chain;
      },
      in: (column: string, values: unknown[]) => {
        left = left.filter((row) => values.includes(row[column]));
        return chain;
      },
      gte: (column: string, value: string) => {
        const when = (text: string) => (/^\d{4}-\d{2}-\d{2}$/.test(value) ? text : Date.parse(text));
        left = left.filter((row) => row[column] !== null && when(at(row, column)) >= when(value));
        return chain;
      },
      lte: (column: string, value: string) => {
        left = left.filter((row) => at(row, column) <= value);
        return chain;
      },
      order: () => chain,
      limit: (count: number) => {
        left = left.slice(0, count);
        return chain;
      },
      maybeSingle: () => answer(left[0] ?? null),
      then: (resolve: (value: unknown) => unknown, reject: (error: unknown) => unknown) =>
        answer(left).then(resolve, reject),
    };
    const answer = (data: unknown): Promise<unknown> => {
      if (broken[table] === "never") return new Promise(() => {});
      return Promise.resolve(
        broken[table] === "error"
          ? { data: null, count: null, error: { message: "secret words from the database" } }
          : { data, count: Array.isArray(data) ? data.length : null, error: null },
      );
    };
    return chain;
  };
  return { client: { from } as unknown as SupabaseClient, asked };
}

const viewerOn = (client: SupabaseClient) => ({ userId: ME, client }) as unknown as Viewer;

async function desk(
  rows: Tables = tables(),
  options: {
    broken?: Record<string, "error" | "never">;
    date?: string | null;
    week?: string | null;
    now?: string;
    limits?: Partial<PartLimits>;
    device?: string;
  } = {},
) {
  const { client, asked } = fakeClient(rows, options.broken);
  const data = await loadLiveDesk(
    viewerOn(client),
    options.now ?? NOW,
    options.date ?? null,
    options.week ?? null,
    { ...PART_LIMIT_MS, ...options.limits },
    options.device ?? null,
  );
  return { data, asked };
}

beforeEach(() => {
  google.events = [
    event("s1", "cal-school", `${DAY}T11:00:00-03:00`, `${DAY}T11:50:00-03:00`),
    event("p1", "cal-school", `${DAY}T12:30:00-03:00`, `${DAY}T13:15:00-03:00`),
    event("w1", "cal-work", "2026-04-17T09:00:00-03:00", "2026-04-17T13:00:00-03:00"),
    event("next", "cal-work", "2026-04-22T09:00:00-03:00", "2026-04-22T13:00:00-03:00"),
  ];
  google.asked = [];
  google.fail = null;
  google.shiftsFail = false;
  mindStub.calls = [];
  mindStub.answer = async () => ({ mind: null, notes: [] });
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

const made: string[] = [];
afterAll(async () => {
  await Promise.all(made.map((dir) => rm(dir, { recursive: true, force: true })));
});

describe("the account's own day", () => {
  test("is the day the snapshot folder makes of the same rows", async () => {
    const rows = tables();
    rows.v2_rules = [{ user_id: ME, enabled: false, rules: RULES }];
    const dir = await mkdtemp(path.join(os.tmpdir(), "v2-live-desk-"));
    made.push(dir);
    const files: Record<string, unknown> = {
      "snapshot.json": { userId: ME, timeZone: ZONE, takenAt: NOW, capCalendarIds: [] },
      "rules.json": RULES,
      "tasks.json": rows.tasks,
      "groups.json": rows.groups,
      "income_sources.json": rows.income_sources,
      "calendar-events.json": google.events,
    };
    for (const [name, body] of Object.entries(files)) {
      await writeFile(path.join(dir, name), JSON.stringify(body), "utf8");
    }

    const folder = await loadLocalDesk(dir, NOW, null, null);
    const { data } = await desk(rows);
    expect(data.today.input).toEqual(folder.today.input);
    expect(data.today.lanes).toEqual(folder.today.lanes);
    expect(data.today.tags).toEqual(folder.today.tags);
    expect(data.quests).toEqual(folder.quests);
    expect(data.today.calendar?.events.map(({ id, start, end, title }) => ({ id, start, end, title }))).toEqual(
      folder.today.calendar?.events.map(({ id, start, end, title }) => ({ id, start, end, title })),
    );
    // Four hours on Friday count toward the cap.
    expect(data.today.input.week.capHoursElsewhere).toBe(4);
  });

  test("needs no rules row: zone, waking hours and lanes come from the old app", async () => {
    const { data } = await desk();
    const { rules, date } = data.today.input;
    expect(date).toBe(DAY);
    expect(rules.timeZone).toBe(ZONE);
    expect(rules.wakeByWeekday[3]).toBe("07:00");
    expect(rules.lightsOut).toBe("23:00");
    // The group in use is a lane; the archived one and another account's are not.
    expect(data.today.lanes).toEqual([{ key: "g-school", label: "Seminar", color: "#FF8800" }]);
    const essay = data.today.input.candidates.find((candidate) => candidate.id === "essay");
    expect(essay).toMatchObject({ lane: "g-school", kind: "step", hard: false });
    expect(data.notes).toEqual([]);
    expect(data.trouble).toEqual({});
  });

  test("every pair of waking hours the old app takes makes a day that can be planned", async () => {
    const groups = [{ id: "g", name: "Seminar", color: null, archived: false, google_calendar_id: null }];
    for (let from = 0; from <= 23; from += 1) {
      for (let to = from + 1; to <= 24; to += 1) {
        const { planner } = liveRules(
          { timezone: ZONE, wakeStartHour: from, wakeEndHour: to, dailySpendEstimate: null },
          null,
          groups,
        );
        const { startMs, endMs } = dayWindow(DAY, planner);
        const hours = (endMs - startMs) / 3_600_000;
        expect(hours, `${from} to ${to}`).toBeLessThanOrEqual(24);
        for (const now of [`${DAY}T00:30:00-03:00`, `${DAY}T10:20:00-03:00`, `${DAY}T23:40:00-03:00`]) {
          expect([DAY, "2026-04-14"], `${from} to ${to}`).toContain(planningDate(now, planner));
        }
      }
    }
  });

  test("odd rows still make a day the browser can plan", async () => {
    const rows = tables();
    rows.tasks = [
      task("none", { title: null }),
      task("blank", { title: "   ", estimated_minutes: 0, group_id: "g-gone" }),
      task("huge", { estimated_minutes: 100_000, due_date: DAY }),
      task("short", { due_date: DAY, due_time: "09:00:00", duration_min: 0 }),
      task("long", { due_date: DAY, due_time: "23:50:00", duration_min: 600 }),
      task("far", { due_date: "0001-01-01" }),
      task("later", { due_date: "9999-12-31", due_time: "23:59:59" }),
    ];
    google.events = [
      event("day", "cal-school", DAY, "2026-04-16", { allDay: true }),
      event("back", "cal-school", `${DAY}T12:00:00-03:00`, `${DAY}T11:00:00-03:00`),
      event("point", "cal-school", `${DAY}T12:00:00-03:00`, `${DAY}T12:00:00-03:00`),
    ];
    const { data } = await desk(rows);
    expect(data.today.input.candidates.length).toBeGreaterThan(3);
    for (const energy of [null, "low", "good"] as const) {
      expect(planDay({ ...data.today.input, energy }).blocks.length).toBeGreaterThan(0);
    }
  });

  test("the zone set in the old app wins over a stored rule, so both agree about today", async () => {
    const rows = tables();
    rows.v2_rules = [{ user_id: ME, enabled: true, rules: { ...RULES, planner: { ...RULES.planner, timeZone: "America/Vancouver" } } }];
    // 01:30 in Sao Paulo is still the evening before in Vancouver.
    const { data } = await desk(rows, { now: "2026-04-15T08:30:00-03:00" });
    expect(data.today.input.rules.timeZone).toBe(ZONE);
  });

  test("is read on the clock of the device that asked, and says which zone the account keeps", async () => {
    const rows = tables();
    rows.user_settings = [{ ...rows.user_settings[0], timezone: "America/Vancouver" }];
    // 03:30 in Sao Paulo is 23:30 the evening before in Vancouver.
    const now = "2026-04-15T03:30:00-03:00";
    const home = (await desk(rows, { now })).data;
    expect([home.today.input.rules.timeZone, home.accountZone]).toEqual([steadyZone("America/Vancouver"), "America/Vancouver"]);
    expect(home.today.input.date).toBe("2026-04-14");

    google.asked.length = 0;
    const away = (await desk(rows, { now, device: ZONE })).data;
    expect([away.today.input.rules.timeZone, away.accountZone]).toEqual([ZONE, "America/Vancouver"]);
    expect(away.today.input.date).toBe("2026-04-15");
    expect(away.today.calendar?.timeZone).toBe(ZONE);
    expect(away.money?.today).toBe("2026-04-15");
    // A task for 15:00 was written in Vancouver, where that is seven in the evening here.
    expect(away.today.input.fixed.find((entry) => entry.id === "task:call")?.start).toBe("2026-04-15T19:00:00-03:00");
    // The week is asked of Google from its own midnight.
    expect(google.asked.some((ask) => Date.parse(ask.timeMin) === Date.parse("2026-04-13T00:00:00-03:00"))).toBe(true);
  });

  test("a device's zone settles it for an account that never chose one", async () => {
    const rows = tables();
    rows.user_settings = [{ ...rows.user_settings[0], timezone: "UTC" }];
    const { data } = await desk(rows, { device: ZONE });
    expect(data.notes).toEqual([]);
    expect(data.accountZone).toBe("UTC");
  });

  test("settings that could not be read are said on a device that gave its zone too", async () => {
    const { data } = await desk(tables(), { device: ZONE, broken: { user_settings: "error" } });
    expect(data.today.input.rules.timeZone).toBe(ZONE);
    expect(data.notes).toContain(LIVE_COPY.settingsButZone);
    expect(data.notes).not.toContain(LIVE_COPY.settings);
    expect(data.accountZone).toBeNull();
  });

  test("says whose every task is, by id: timed, pushed and finished ones too", async () => {
    const rows = tables();
    rows.tasks.push(
      task("timed", { group_id: "g-school", due_date: DAY, due_time: "18:00", duration_min: 30 }),
      task("sent", { group_id: "g-old", due_date: DAY, due_time: "17:00", duration_min: 30, gcal_event_id: "m1", gcal_calendar_id: "primary" }),
      task("sent-done", { group_id: "g-old", status: "done", completed_at: "2026-04-14T18:00:00+00:00", gcal_event_id: "m2", gcal_calendar_id: "primary" }),
    );
    google.events = [
      ...google.events,
      event("m1", "me@example.com", `${DAY}T17:00:00-03:00`, `${DAY}T17:30:00-03:00`),
      event("m2", "me@example.com", "2026-04-14T17:00:00-03:00", "2026-04-14T17:30:00-03:00"),
    ];
    const { data } = await desk(rows);
    // An open task with an hour of its own is listed as well, so it has its tag.
    expect(data.today.tags.timed).toEqual(data.today.tags.essay);
    expect(data.today.groupIds).toEqual({
      essay: "g-school", timed: "g-school", read: "g-school", sent: "g-old", "sent-done": "g-old",
      "me@example.com:m1": "g-old", "me@example.com:m2": "g-old",
    });
  });

  test("a task pushed to the main calendar is on the day once, though Google calls that calendar by its address", async () => {
    // The old app saves "primary"; Google's list names the calendar by the
    // account's address. The event is at 14:00 in Vancouver, 19:00 here.
    const rows = tables();
    rows.tasks.push(
      task("sent", { due_date: DAY, due_time: "14:00", duration_min: 30, gcal_event_id: "m1", gcal_calendar_id: "primary" }),
    );
    google.events = [...google.events, event("m1", "me@example.com", `${DAY}T19:00:00-03:00`, `${DAY}T19:30:00-03:00`)];
    const { data } = await desk(rows);
    const mine = data.today.input.fixed.filter((entry) => ["Task sent", "Event m1"].includes(entry.title));
    expect(mine.map((entry) => [entry.id, entry.source, entry.start])).toEqual([["task:sent", "google", `${DAY}T19:00:00-03:00`]]);
  });

  test("says when nobody ever chose a zone", async () => {
    const rows = tables();
    rows.user_settings = [{ ...rows.user_settings[0], timezone: "UTC" }];
    expect((await desk(rows)).data.notes).toEqual([LIVE_COPY.zoneUnset]);
    rows.user_settings = [];
    expect((await desk(rows)).data.notes).toEqual([LIVE_COPY.zoneUnset]);
  });

  test("puts a task that was pushed to Google on the day once, where Google has it", async () => {
    const { data } = await desk();
    const fixed = data.today.input.fixed.map((entry) => [entry.id, entry.source]);
    expect(fixed).toContainEqual(["task:pushed", "google"]);
    // A task pushed with no calendar of its own is saved as "primary", and
    // Google's list names that calendar by the account's address.
    const rows = tables();
    rows.tasks.push(task("sent", { due_date: DAY, due_time: "16:00", duration_min: 30, gcal_event_id: "m1", gcal_calendar_id: "primary" }));
    google.events.push(event("m1", "ana@example.com", `${DAY}T19:00:00-03:00`, `${DAY}T19:30:00-03:00`));
    const sent = (await desk(rows)).data.today.input.fixed.filter((entry) => /m1|sent/.test(`${entry.id} ${entry.title}`));
    expect(sent.map((entry) => [entry.id, entry.source, Date.parse(entry.start)])).toEqual([
      ["task:sent", "google", Date.parse(`${DAY}T19:00:00-03:00`)],
    ]);
    expect(fixed).toContainEqual(["task:call", "task"]);
    expect(data.today.input.candidates.map((candidate) => candidate.id).sort()).toEqual(["bulb", "essay", "late"]);
  });

  test("says when it was read and what is not saved, and does not count that as waiting", async () => {
    const { data } = await desk();
    expect(data.today.notice).toBe(LIVE_COPY.notice.replace("{time}", "10:20"));
    expect(data.today.openAsks).toEqual([]);
    expect(data.today.liveClock).toBe(true);
    expect(data.today.feeds.map((feed) => [feed.feed, feed.state])).toEqual([
      ["calendar", "alive"],
      ["tasks", "alive"],
      ["money", "alive"],
    ]);
    expect(data.today.feeds[0].lastGoodAt).toBe(data.today.input.now);
  });

  test("what was finished lately, and not what was finished long ago", async () => {
    const { data } = await desk();
    expect(data.quests?.done.map((entry) => entry.id)).toEqual(["read"]);
    expect(data.quests?.historyThrough).toBe(DAY);
    // An account that finished nothing has a history all the same: an empty one.
    const rows = tables();
    rows.tasks = rows.tasks.filter((row) => row.status !== "done");
    const none = (await desk(rows)).data.quests;
    expect(none?.done).toEqual([]);
    expect(none?.historyThrough).toBe(DAY);
  });
});

describe("the calendar", () => {
  test("shows the whole week, and names a linked calendar after its group", async () => {
    const { data } = await desk();
    const calendar = data.today.calendar!;
    expect(calendar.week[0]).toBe("2026-04-13");
    expect(calendar.covered).toEqual(calendar.week);
    expect(calendar.prevWeek).toBe("2026-04-06");
    expect(calendar.nextWeek).toBe("2026-04-20");
    expect(calendar.calendars).toEqual([
      { id: "cal-school", label: "Seminar", color: "#FF8800", writable: true },
      { id: "cal-work", label: "Google's name for cal-work", color: "#6D8FE8", writable: true },
      // Not one of Google's: the task with an hour of its own.
      { id: TASKS_CALENDAR, label: CALENDAR_COPY.tasks, color: null, writable: false },
    ]);
    expect(google.asked).toEqual([
      { userId: ME, timeMin: "2026-04-13T03:00:00.000Z", timeMax: "2026-04-20T03:00:00.000Z" },
    ]);
  });

  test("another week is read as well, and the day still knows its own", async () => {
    const { data } = await desk(tables(), { week: "2026-04-22" });
    expect(data.today.calendar?.week[0]).toBe("2026-04-20");
    expect(data.today.calendar?.events.map((entry) => entry.id)).toEqual(["cal-work:next"]);
    expect(data.today.calendar?.thisWeek).toBe("2026-04-13");
    expect(data.today.input.fixed.some((entry) => entry.id === "cal-school:s1")).toBe(true);
    expect(google.asked).toHaveLength(2);
  });

  test("shows a task that has a time of its own, once, so a taken hour never looks free", async () => {
    const rows = tables();
    rows.tasks.push(
      task("framer", { group_id: "g-school", title: "Call the framer", due_date: "2026-04-17", due_time: "15:00:00", duration_min: 30 }),
      task("no-length", { due_date: "2026-04-17", due_time: "16:00:00" }),
      task("next-week", { due_date: "2026-04-21", due_time: "10:00:00", duration_min: 60 }),
    );
    const { data } = await desk(rows);
    const calendar = data.today.calendar!;
    const view = buildCalendarView(calendar, []);
    const on = (date: string) =>
      view.days.find((day) => day.date === date)!.chips.map((chip) => [chip.title, chip.time, chip.calendar]);
    expect(on("2026-04-17")).toEqual([
      ["Event w1", "09:00 to 13:00", "Google's name for cal-work"],
      ["Call the framer", "15:00 to 15:30", CALENDAR_COPY.tasks],
    ]);
    // Pushed to Google: its event is there, and the task is not beside it.
    expect(on(DAY).map(([title]) => title)).toEqual(["Event s1", "Event p1", "Task call"]);
    // By its task's id, which is how a focus and room view know whose it is.
    expect(view.days.flatMap((day) => day.chips).find((chip) => chip.title === "Call the framer")).toMatchObject({
      kind: "event",
      taskId: "framer",
    });
    // Another week has its own tasks.
    const next = (await desk(rows, { week: "2026-04-22" })).data.today.calendar!;
    expect(next.events.map((entry) => entry.title).sort()).toEqual(["Event next", "Task next-week"]);
  });

  test("names no Tasks calendar in a week that has none", async () => {
    const rows = tables();
    rows.tasks = rows.tasks.filter((row) => row.id !== "call");
    expect((await desk(rows)).data.today.calendar!.calendars.map((entry) => entry.label)).not.toContain(CALENDAR_COPY.tasks);
  });

  test("a week that is no week, or years away, is the week of the day", async () => {
    for (const week of ["2026-02-31", "nonsense", "2031-01-01"]) {
      expect((await desk(tables(), { week })).data.today.calendar?.week[0]).toBe("2026-04-13");
    }
  });
});

describe("a task with a slot of its own today", () => {
  const span = 14 as const;
  const withSlots = () => {
    const rows = tables();
    rows.tasks = [
      task("one", { group_id: "g-school", due_date: "2026-04-20" }),
      task("two", { group_id: "g-school" }),
      task("over", { group_id: "g-school", due_date: DAY, due_time: "08:00:00", duration_min: 30 }),
      task("running", { group_id: "g-school", due_date: DAY, due_time: "10:00:00", duration_min: 60 }),
      task("tonight", { group_id: "g-school", due_date: DAY, due_time: "23:00:00", duration_min: 30 }),
      task("loose", { due_date: DAY, due_time: "21:00:00", duration_min: 30 }),
    ];
    return rows;
  };
  const todayView = (data: DeskScreenData, plan = planDay(data.today.input)) => {
    const { input } = data.today;
    return buildTodayView({
      ...data.today,
      date: input.date,
      now: input.now,
      reference: planReference(input.now, input.date, input.rules).instant,
      timeZone: input.rules.timeZone,
      plan,
      fixed: input.fixed,
      candidates: input.candidates,
      energy: null,
    });
  };

  test("is counted and listed like any other open task, the same number everywhere", async () => {
    const { data } = await desk(withSlots());
    // Never offered to the planner: its hour is taken already.
    expect(data.today.input.candidates.map((candidate) => candidate.id).sort()).toEqual(["one", "two"]);

    const quests = buildQuestsView(data.quests!, new Set(), span);
    expect(quests.lanes.map((lane) => [lane.label, lane.open])).toEqual([["Seminar", 5]]);
    expect(quests.steps.map((step) => step.id).sort()).toEqual(["one", "over", "running", "tonight", "two"]);
    expect(quests.steps.every((step) => step.identity?.label === "Seminar")).toBe(true);
    expect(quests.side.map((step) => step.id)).toEqual(["loose"]);
    expect(todayView(data).lanes.map((lane) => [lane.label, lane.open])).toEqual([["Seminar", 5], ["No lane", 1]]);

    // And it is what the Mind's card for the group says.
    const rows = withSlots();
    const [card] = mindGroups(
      rows.groups as unknown as Parameters<typeof mindGroups>[0],
      rows.tasks as unknown as Parameters<typeof mindGroups>[1],
    );
    expect([card.name, card.openCount]).toEqual(["Seminar", 5]);
  });

  test("is past its date once its time is over and it is still open, and not a minute before", async () => {
    const { data } = await desk(withSlots());
    const when = Object.fromEntries(buildQuestsView(data.quests!, new Set(), span).steps.map((step) => [step.id, step.when]));
    expect(when).toEqual({ one: "later", two: "none", over: "past", running: "today", tonight: "today" });
    expect(buildQuestsView(data.quests!, new Set(), span).lanes[0].past).toBe(1);
    expect(todayView(data).pastDue.map((line) => [line.id, line.date])).toEqual([["over", "Today at 08:00"]]);
  });

  test("a time gone by today is said as today's, and a day gone by as its date", async () => {
    const rows = tables();
    rows.tasks = [
      task("early", { due_date: DAY, due_time: "00:15:00" }),
      task("old", { due_date: "2026-04-10" }),
    ];
    const { data } = await desk(rows);
    // As on a day with no room for either: what the planner placed is on the line instead.
    const full = { ...planDay(data.today.input), blocks: [] };
    expect(todayView(data, full).pastDue.map((line) => [line.id, line.date])).toEqual([["early", "Today at 00:15"], ["old", "10 April"]]);
    expect(buildQuestsView(data.quests!, new Set(), span).side.map((step) => [step.id, step.due])).toEqual(
      expect.arrayContaining([["early", "Today at 00:15"], ["old", "10 April"]]),
    );
  });
});

describe.each([
  ["summer", "2026-07-15", "2026-07-16"],
  // Older zone data has Vancouver an hour further behind here (view/zone.ts).
  ["winter", "2028-01-12", "2028-01-13"],
])("a Vancouver account read in Sao Paulo, in %s", (_season, day, next) => {
  const rowsWith = (...tasks: Row[]) => {
    const rows = tables();
    rows.user_settings = [{ ...rows.user_settings[0], timezone: "America/Vancouver" }];
    rows.tasks = tasks;
    return rows;
  };
  const away = async (rows: Tables, now: string, over: Parameters<typeof desk>[1] = {}) =>
    (await desk(rows, { now, device: ZONE, ...over })).data;
  const startOf = (data: DeskScreenData, id: string) => data.today.input.fixed.find((entry) => entry.id === `task:${id}`)?.start;
  const questsOf = (data: DeskScreenData) =>
    Object.fromEntries(buildQuestsView(data.quests!, new Set(), 7).side.map((step) => [step.id, [step.when, step.due]]));

  test("two tasks for 15:00 are at one time, pushed to Google or not, and stay there when the calendar cannot be read", async () => {
    const rows = rowsWith(
      task("kept", { due_date: day, due_time: "15:00:00", duration_min: 30 }),
      task("sent", { due_date: day, due_time: "15:00:00", duration_min: 30, gcal_event_id: "m1", gcal_calendar_id: "primary" }),
    );
    google.events = [event("m1", "me@example.com", `${day}T15:00:00-07:00`, `${day}T15:30:00-07:00`)];
    const now = `${day}T10:20:00-03:00`;
    const read = await away(rows, now);
    const seven = `${day}T19:00:00-03:00`;
    expect(startOf(read, "kept")).toBe(seven);
    expect(Date.parse(startOf(read, "sent")!)).toBe(Date.parse(seven));
    const chips = buildCalendarView(read.today.calendar!, []).days.find((entry) => entry.date === day)!.chips;
    expect(chips.map((chip) => chip.time)).toEqual(["19:00 to 19:30", "19:00 to 19:30"]);

    google.fail = "broken";
    const blind = await away(rows, now);
    expect([startOf(blind, "kept"), startOf(blind, "sent")]).toEqual([seven, seven]);
  });

  test("a time is past when it is past in Vancouver, and is told on the clock here", async () => {
    const rows = rowsWith(task("early", { due_date: day, due_time: "08:00:00" }));
    expect(questsOf(await away(rows, `${day}T11:30:00-03:00`)).early).toEqual(["today", expect.any(String)]);
    expect(questsOf(await away(rows, `${day}T12:30:00-03:00`)).early).toEqual(["past", "Today at 12:00"]);
  });

  test("near midnight a time may be the next day here, and a date with no time never is", async () => {
    const rows = rowsWith(
      task("late", { due_date: day, due_time: "21:30:00", duration_min: 30 }),
      task("late-open", { due_date: day, due_time: "21:30:00" }),
      task("dated", { due_date: day }),
    );
    google.fail = "broken";
    // 22:30 here is 18:30 there: the same day on both.
    const evening = await away(rows, `${day}T22:30:00-03:00`);
    expect(evening.today.input.date).toBe(day);
    expect(startOf(evening, "late")).toBeUndefined();
    const said = questsOf(evening);
    expect(Object.keys(said).sort()).toEqual(["dated", "late", "late-open"]);
    expect([said.dated[0], said.late[0], said["late-open"][0]]).toEqual(["today", "soon", "soon"]);

    // 00:30 here is 20:30 there, still the day before: the times are ahead, the day is over.
    const night = await away(rows, `${next}T00:30:00-03:00`);
    expect(night.today.input.date).toBe(next);
    expect(startOf(night, "late")).toBe(`${next}T01:30:00-03:00`);
    const due = Object.fromEntries(night.today.input.candidates.map((candidate) => [candidate.id, candidate.due]));
    expect(due).toEqual({ "late-open": `${next}T01:30:00-03:00`, dated: `${day}T23:59:00-03:00` });
    expect(questsOf(night).dated[0]).toBe("past");

    google.fail = null;
    google.events = [];
    const week = buildCalendarView((await away(rows, `${day}T22:30:00-03:00`)).today.calendar!, []).days;
    expect(week.filter((entry) => entry.chips.length > 0).map((entry) => [entry.date, entry.chips[0].time])).toEqual([
      [next, "01:30 to 02:00"],
    ]);
  });

  test("a routine and a thought are read on the account's clock too", async () => {
    const rows = rowsWith();
    rows.recurring_tasks = [
      { id: "r-1", user_id: ME, title: "Stretch", frequency: "daily", weekdays: null, day_of_month: null, interval_days: null, start_date: null, due_time: "21:30:00", duration_min: 10, groups: null, archived: false },
    ];
    rows.recurring_task_completions = [{ user_id: ME, rule_id: "r-1", occurred_on: day }];
    const data = await away(rows, `${next}T10:00:00-03:00`);
    expect(data.routines?.today.map((row) => [row.time, row.done])).toEqual([["01:30", true]]);
    expect(mindStub.calls[0][2]).toEqual({ here: ZONE, account: steadyZone("America/Vancouver") });
  });

  test("at home nothing is moved", async () => {
    const rows = rowsWith(task("kept", { due_date: day, due_time: "15:00:00", duration_min: 30 }));
    for (const device of [undefined, "America/Vancouver"]) {
      const { data } = await desk(rows, { now: `${day}T10:20:00-07:00`, device });
      expect(startOf(data, "kept")).toBe(`${day}T15:00:00-07:00`);
    }
  });
});

describe("whose clock a time is on", () => {
  const read = async (settings: Row[], broken?: Record<string, "error">) => {
    const rows = tables();
    rows.user_settings = settings;
    const { data } = await desk(rows, { device: ZONE, broken });
    return { start: data.today.input.fixed.find((entry) => entry.id === "task:call")?.start, zone: data.accountZone };
  };

  test("an account that never chose one is on UTC, as the old app sends its tasks to Google, and the desk can say so", async () => {
    const noon = { start: `${DAY}T12:00:00-03:00`, zone: "UTC" };
    expect(await read([{ user_id: ME, timezone: "UTC" }])).toEqual(noon);
    expect(await read([])).toEqual(noon);
  });

  test("when the settings cannot be read it is the desk's, and a note says a time may be off", async () => {
    expect(await read([], { user_settings: "error" })).toEqual({ start: `${DAY}T15:00:00-03:00`, zone: null });
    expect(LIVE_COPY.settingsButZone).toMatch(/time may be off/);
  });
});

describe("the money", () => {
  test("is the accounts, the ledger and the old app's own forecast", async () => {
    const { data } = await desk();
    const money = data.money!;
    expect(money.currency).toBe("BRL");
    expect(money.accounts).toEqual([
      { id: "a-1", name: "Everyday", kind: "checking", balance: 1200.5, currency: "BRL" },
    ]);
    expect(money.rows).toEqual([
      { id: "c-1", on: "2026-04-14", direction: "out", amount: 12.5, account: "Everyday", category: "Food", note: "Bread" },
    ]);
    expect(money.ledgerLastOn).toBe("2026-04-14");
    expect(money.forecast).toHaveLength(61);
    expect(money.forecast[0].date).toBe(DAY);
    // The bill and the grant are named on their days, which is what the schedule words are for.
    const marks = buildForecastView(money, 14).list.flatMap((cell) => cell.marks.map((mark) => mark.label));
    expect(marks).toEqual(["Phone 50", "Grant 500"]);
  });

  test("today shows what is due today, and never what was already spent or received as if it were coming", async () => {
    const rows = tables();
    rows.balance_changes.push(
      { ...rows.balance_changes[0], id: "c-2", occurred_at: DAY, direction: "out", amount: "23.5", note: "Groceries" },
      { ...rows.balance_changes[0], id: "c-3", occurred_at: DAY, direction: "in", amount: "80", note: "Refund" },
    );
    const quiet = (await desk(rows)).data.money!;
    expect(buildComingView(quiet, 14).items.map((item) => [item.name, item.inDays])).toEqual([["Phone", 3], ["Grant", 5]]);
    expect(buildForecastView(quiet, 14).list[0].marks).toEqual([]);

    // The rent and the pay that land today, on a day something was spent too.
    rows.recurring_expenses.push({ ...rows.recurring_expenses[0], id: "b-2", name: "Rent", amount: "900.00", day_of_month: 15 });
    rows.income_sources[1] = { ...rows.income_sources[1], fixed_day: 15 };
    const due = (await desk(rows)).data.money!;
    expect(buildForecastView(due, 14).list[0].marks.map((mark) => mark.label)).toEqual(["Grant 500", "Rent 900"]);
    expect(buildComingView(due, 14).items.filter((item) => item.inDays === 0).map((item) => [item.kind, item.name, item.amount])).toEqual([
      ["in", "Grant", "500"],
      ["out", "Rent", "900"],
    ]);
    // The balance is still the old app's own.
    expect(due.forecast[0].projected).toBe(1200.5);
  });

  test("starts on the calendar day while last night's day is still being lived", async () => {
    const rows = tables();
    rows.user_settings = [{ ...rows.user_settings[0], wake_end_hour: 2 }];
    const { data } = await desk(rows, { now: "2026-04-16T00:40:00-03:00" });
    expect(data.today.input.date).toBe(DAY);
    expect(data.money?.today).toBe(DAY);
    expect(data.money?.forecast[0].date).toBe("2026-04-16");
  });

  test("on another day, what is coming is counted from that day", async () => {
    const coming = async (date: string) =>
      buildComingView((await desk(tables(), { date })).data.money!, 30).items.map((item) => [item.name, item.inDays]);
    expect(await coming(DAY)).toEqual([["Phone", 3], ["Grant", 5]]);
    // The phone's 18th is behind the 20th, and the next one is 28 days on.
    expect(await coming("2026-04-20")).toEqual([["Grant", 0], ["Phone", 28]]);
    // A day already gone: the forecast still starts today, and nothing before it is made up.
    expect(await coming("2026-04-10")).toEqual([["Phone", 8], ["Grant", 10]]);
  });

  test("words a schedule the way the money view reads it", () => {
    const none = { day_of_month: null, weekday: null, interval_days: null, start_date: null };
    expect(scheduleWords({ ...none, frequency: "monthly", day_of_month: 5 })).toBe("monthly on day 5");
    expect(scheduleWords({ ...none, frequency: "weekly", weekday: 1 })).toBe("weekly on Monday");
    expect(scheduleWords({ ...none, frequency: "daily" })).toBe("daily");
    expect(scheduleWords({ ...none, frequency: "custom", interval_days: 14, start_date: "2026-03-01" })).toBe(
      "every 14 days from 2026-03-01",
    );
  });

  test("says when pay by the hour is missing from the forecast", async () => {
    google.shiftsFail = true;
    const { data } = await desk();
    expect(data.notes).toEqual([LIVE_COPY.shifts]);
    expect(data.money?.forecast).toHaveLength(61);
  });
});

describe("each part fails alone", () => {
  test("a calendar that is off, broken or silent costs the day its events and nothing else", async () => {
    for (const [fail, line] of [
      ["off", LIVE_COPY.calendar.off],
      ["broken", LIVE_COPY.calendar.failed],
      ["never", LIVE_COPY.calendar.late],
    ] as const) {
      google.fail = fail;
      const { data } = await desk(tables(), { limits: { calendar: 30 } });
      expect(data.today.calendar, fail).toBeNull();
      expect(data.trouble, fail).toEqual({ calendar: line });
      expect(data.notes, fail).toEqual([line]);
      expect(data.today.feeds[0], fail).toMatchObject({ feed: "calendar", state: "failing", lastGoodAt: null });
      expect(data.today.input.candidates.length, fail).toBeGreaterThan(0);
      expect(data.money?.accounts, fail).toHaveLength(1);
      expect(data.quests, fail).not.toBeNull();
      expect(JSON.stringify(data), fail).not.toMatch(/secret|example\.com/);
    }
  });

  test("with the calendar or the income list unread, a weekly cap counts as used up", async () => {
    const rows = tables();
    rows.v2_rules = [{ user_id: ME, enabled: false, rules: RULES }];
    google.fail = "broken";
    expect((await desk(rows)).data.today.input.week.capHoursElsewhere).toBe(24);
    google.fail = null;
    const { data } = await desk(rows, { broken: { income_sources: "error" } });
    expect(data.today.input.week.capHoursElsewhere).toBe(24);
  });

  test("a calendar Google left out is said, and the rest of the week stays", async () => {
    const rows = tables();
    rows.v2_rules = [{ user_id: ME, enabled: false, rules: RULES }];
    google.skips = true;
    const { data } = await desk(rows);
    google.skips = false;
    expect(data.notes).toContain(LIVE_COPY.calendarPart);
    expect(data.today.calendar?.events.length).toBeGreaterThan(0);
    expect(data.today.feeds.find((dot) => dot.feed === "calendar")?.state).toBe("failing");
    expect(data.today.input.week.capHoursElsewhere).toBe(24);
    expect((await desk(rows)).data.notes).not.toContain(LIVE_COPY.calendarPart);
  });

  test("tasks that could not be read are not an empty list", async () => {
    const { data } = await desk(tables(), { broken: { tasks: "error" } });
    expect(data.trouble?.tasks).toBe(LIVE_COPY.tasks.failed);
    expect(data.quests).toBeNull();
    expect(data.today.calendar?.events.length).toBeGreaterThan(0);
    expect(data.money).not.toBeNull();
    // The Mind is told that they are unknown, not that there are none.
    expect((mindStub.calls[0][3] as { tasks: unknown }).tasks).toBeNull();
  });

  test("money that could not be read, or a forecast that did not come", async () => {
    const unread = (await desk(tables(), { broken: { accounts: "error" } })).data;
    expect(unread.money).toBeNull();
    expect(unread.trouble).toEqual({ money: LIVE_COPY.money.failed });
    expect(unread.quests).not.toBeNull();

    // A forecast with a list missing would draw a wrong balance: none is drawn,
    // and the panes it feeds are told so. The accounts and the ledger stay.
    for (const table of ["spend_overrides", "inventory_items"]) {
      google.shiftsFail = true;
      const part = (await desk(tables(), { broken: { [table]: "error" } })).data;
      expect(part.notes, table).toEqual([LIVE_COPY.forecast]);
      expect(part.trouble, table).toEqual({ forecast: LIVE_COPY.forecast });
      expect(part.money?.forecast, table).toEqual([]);
      expect(part.money?.accounts, table).toHaveLength(1);
      expect(part.money?.rows, table).toHaveLength(1);
      google.shiftsFail = false;
    }

    const late = (await desk(tables(), { broken: { spend_overrides: "never" }, limits: { money: 540 } })).data;
    expect(late.notes).toEqual([LIVE_COPY.forecast]);
    expect(late.trouble).toEqual({ forecast: LIVE_COPY.forecast });
    expect(late.money?.accounts).toHaveLength(1);
    expect(late.money?.forecast).toEqual([]);
  });

  test("settings, rules or groups that could not be read are said, and the day is still made", async () => {
    const settings = (await desk(tables(), { broken: { user_settings: "error" } })).data;
    expect(settings.today.input.rules.timeZone).toBe("UTC");
    // The forecast asks the same table for the shopping day.
    expect(settings.notes).toEqual([LIVE_COPY.settings, LIVE_COPY.forecast]);
    const rules = (await desk(tables(), { broken: { v2_rules: "error" } })).data;
    expect(rules.notes).toEqual([LIVE_COPY.rules]);
    expect(rules.today.lanes).toHaveLength(1);
    const groups = (await desk(tables(), { broken: { groups: "error" } })).data;
    expect(groups.notes).toEqual([LIVE_COPY.groups]);
    expect(groups.today.input.candidates.length).toBeGreaterThan(0);
  });

  test("a Mind that fails or never answers costs the desk only the Mind", async () => {
    mindStub.answer = async () => {
      throw new Error("secret words from the vault");
    };
    const failed = (await desk()).data;
    expect(failed.trouble).toEqual({ mind: LIVE_COPY.mind.failed });
    expect(JSON.stringify(failed)).not.toContain("secret");
    mindStub.answer = () => new Promise(() => {});
    const late = (await desk(tables(), { limits: { mind: 20 } })).data;
    expect(late.trouble).toEqual({ mind: LIVE_COPY.mind.late });
    expect(late.today.input.candidates.length).toBeGreaterThan(0);
  });

  test("notes that did not answer are a feed that is down; notes nobody connected are none", async () => {
    const vaultDots = async (mind: Row) => {
      mindStub.answer = async () => ({ mind, notes: [] });
      return (await desk()).data.today.feeds.filter((feed) => feed.feed === "vault").map((feed) => feed.state);
    };
    expect(await vaultDots({ vaultReadAt: NOW })).toEqual(["alive"]);
    expect(await vaultDots({ vaultReadAt: null, vault: "unread" })).toEqual(["failing"]);
    expect(await vaultDots({ vaultReadAt: null, vault: "not-connected" })).toEqual([]);
  });

  test("with everything refused there is still a desk, and it says what is missing", async () => {
    google.fail = "broken";
    const broken = Object.fromEntries(Object.keys(tables()).map((table) => [table, "error" as const]));
    const { data } = await desk(tables(), { broken });
    expect(Object.keys(data.trouble ?? {}).sort()).toEqual(["calendar", "done", "money", "tasks"]);
    expect(JSON.stringify(data)).not.toContain("secret");
  });
});

describe("whose data it is", () => {
  test("every question carries the id the session check returned", async () => {
    const { data, asked } = await desk(tables(), { week: "2026-04-22" });
    expect(asked.length).toBeGreaterThan(12);
    for (const ask of asked) expect(ask.user, ask.table).toBe(ME);
    for (const ask of google.asked) expect(ask.userId).toBe(ME);
    expect(JSON.stringify(data)).not.toMatch(/Somebody else|9999999/);
  });

  test("columns are named, and the settings row's keys are never asked for", async () => {
    const { asked } = await desk();
    for (const ask of asked) {
      expect(ask.select, ask.table).not.toBe("");
      expect(ask.select, ask.table).not.toContain("*");
      expect(ask.select, ask.table).not.toMatch(/api_key|token|hash|secret/);
    }
    expect([...new Set(asked.map((ask) => ask.table))]).not.toEqual(
      expect.arrayContaining([expect.stringMatching(/google_tokens|v2_outbox|v2_channels/)]),
    );
  });

  test("the Mind gets the rows that were read, once", async () => {
    const { asked } = await desk();
    expect(mindStub.calls).toHaveLength(1);
    const [viewer, now, zone, rows] = mindStub.calls[0] as [Viewer, string, string, { groups: Row[]; tasks: Row[] }];
    expect(viewer.userId).toBe(ME);
    expect(now).toBe("2026-04-15T13:20:00.000Z");
    expect(zone).toEqual({ here: ZONE, account: ZONE });
    expect(rows.groups).toHaveLength(2);
    expect(rows.tasks).toHaveLength(5);
    expect(asked.filter((ask) => ask.table === "tasks")).toHaveLength(2);
  });
});
