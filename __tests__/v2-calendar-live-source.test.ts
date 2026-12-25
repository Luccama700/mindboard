// Stage 1, lane A: a source that read the real clock keeps it running.
//
// `CalendarPane` and `DayProvider` could run their clocks, but nothing told
// them when to: no caller passed `liveClock`, so on a local folder (whose `now`
// is the real clock) the line still said 10:20 after 45 minutes (23 Dec
// review). The folder loaders now say so on the data, and the screens read it.
// These tests go through the loaders, not a hand-set prop.

import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { createElement, type ComponentType } from "react";

import { act, cleanup, render, screen } from "@testing-library/react";
import { afterAll, afterEach, describe, expect, test, vi } from "vitest";

import { sampleDay } from "@/app/lib/v2/fixtures/sample-day";
import { sampleWeek } from "@/app/lib/v2/fixtures/sample-week";
import { loadLocalDesk } from "@/app/lib/v2/local/desk";
import { loadLocalToday, loadLocalWeek } from "@/app/lib/v2/local/snapshot";
import type { CalendarScreenData, TodayScreenData } from "@/app/lib/v2/view/screen-data";
import { CalendarPane } from "@/app/v2/_components/calendar/calendar-pane";
import { DayProvider, useDay } from "@/app/v2/_components/day-provider";
import { DAY_PANE_BODIES } from "@/app/v2/_desk/day-panes";
import { DeskDataProvider } from "@/app/v2/_desk/desk-data-provider";
import { TICK_MS } from "@/app/v2/_desk/use-now";

const USER = "11111111-1111-4111-8111-111111111111";
const ZONE = "America/Phoenix";
const DAY = "2026-04-15";
const NOW = `${DAY}T10:20:00-07:00`;

const FILES: Record<string, string> = {
  "snapshot.json": JSON.stringify({ userId: USER, timeZone: ZONE, takenAt: `${DAY}T09:05:00-07:00`, capCalendarIds: [] }),
  "rules.json": JSON.stringify({
    planner: {
      timeZone: ZONE,
      wakeByWeekday: ["07:30", "07:30", "07:30", "07:30", "07:30", "07:30", "07:30"],
      lightsOut: "23:30",
      noFocusBefore: "08:30",
    },
    lanes: [],
    feedLabels: {},
  }),
  "tasks.json": "[]",
  "groups.json": "[]",
  "income_sources.json": "[]",
  "calendar-events.json": JSON.stringify([
    {
      id: "cal-a:ev-1",
      summary: "Invented seminar",
      start: `${DAY}T09:00:00-07:00`,
      end: `${DAY}T10:00:00-07:00`,
      allDay: false,
      calendarId: "cal-a",
    },
  ]),
};

const made: string[] = [];
async function folder(): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), "v2-live-source-"));
  made.push(dir);
  for (const [name, body] of Object.entries(FILES)) await writeFile(path.join(dir, name), body, "utf8");
  return dir;
}

afterAll(async () => {
  await Promise.all(made.map((dir) => rm(dir, { recursive: true, force: true })));
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

/** The machine's clock is the source's: what a page reading a folder sees. */
function clockAtSource() {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(NOW));
}

function minutesPass(minutes: number) {
  act(() => {
    vi.advanceTimersByTime(minutes * TICK_MS);
  });
}

const nowText = () => document.querySelector(".v2-cal-now")?.textContent ?? null;

const pane = (data: CalendarScreenData) =>
  render(createElement(CalendarPane, { data, planned: [], basePath: "/v2/week" }));

function ClockLabel() {
  return createElement("output", { "data-testid": "clock" }, useDay().clock);
}
// The provider's children go in as an argument (react/no-children-prop), which
// its props type, with `children` required, does not describe.
const Provider = DayProvider as ComponentType<{ data: TodayScreenData }>;
const day = (data: TodayScreenData) =>
  render(createElement(Provider, { data }, createElement(ClockLabel)));

describe("a local folder", () => {
  test("says its clock is live, on the week and on the day", async () => {
    const dir = await folder();
    const week = await loadLocalWeek(dir, NOW, null);
    const today = await loadLocalToday(dir, NOW, null);
    expect(week.calendar?.liveClock).toBe(true);
    expect(today.liveClock).toBe(true);
    expect(today.calendar?.liveClock).toBe(true);
  });

  test("moves the calendar's now line with no flag in the URL", async () => {
    const { calendar } = await loadLocalWeek(await folder(), NOW, null);
    if (calendar === null) throw new Error("no calendar");
    clockAtSource();
    pane(calendar);
    expect(nowText()).toBe("Now 10:20");
    minutesPass(45);
    expect(nowText()).toBe("Now 11:05");
  });

  test("moves the day's clock label too", async () => {
    const today = await loadLocalToday(await folder(), NOW, null);
    clockAtSource();
    day(today);
    expect(screen.getByTestId("clock").textContent).toBe("10:20");
    minutesPass(45);
    expect(screen.getByTestId("clock").textContent).toBe("11:05");
  });
});

describe("the desk, as it renders the calendar pane", () => {
  test("reading a folder, the pane's now line and the day's clock both run", async () => {
    const desk = await loadLocalDesk(await folder(), NOW, null, null);
    expect(desk.today.liveClock).toBe(true);
    expect(desk.today.calendar?.liveClock).toBe(true);
    clockAtSource();
    const Desk = DeskDataProvider as ComponentType<{ data: typeof desk }>;
    const CalendarBody = DAY_PANE_BODIES.calendar;
    render(
      createElement(
        Desk,
        { data: desk },
        createElement(Provider, { data: desk.today }, createElement(CalendarBody), createElement(ClockLabel)),
      ),
    );
    expect(nowText()).toBe("Now 10:20");
    expect(screen.getByTestId("clock").textContent).toBe("10:20");
    minutesPass(45);
    expect(nowText()).toBe("Now 11:05");
    expect(screen.getByTestId("clock").textContent).toBe("11:05");
  });
});

describe("the sample", () => {
  test("does not say it is live, so it stays at 10:20", () => {
    expect(sampleWeek(null).liveClock).toBeUndefined();
    expect(sampleDay().liveClock).toBeUndefined();
    clockAtSource();
    pane(sampleWeek(null));
    day(sampleDay());
    minutesPass(45);
    expect(nowText()).toBe("Now 10:20");
    expect(screen.getByTestId("clock").textContent).toBe("10:20");
  });
});
