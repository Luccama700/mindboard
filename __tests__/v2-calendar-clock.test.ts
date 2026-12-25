// Stage 1, lane A: the rolling now line.
//
// The only clock read used to be on the server, once per request, so the
// calendar on the TV said 09:30 until somebody reloaded it. `useNow` moves the
// line on every minute and when the page is shown again. The sample stays
// pinned at 10:20 unless the URL carries `?now=live`, so every screenshot and
// every other test of the sample is unchanged.
//
// Fake timers fake Date as well, so "a minute passes" is exact.

import { createElement, type ComponentType } from "react";

import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { sampleDay } from "@/app/lib/v2/fixtures/sample-day";
import { sampleWeek } from "@/app/lib/v2/fixtures/sample-week";
import { SAMPLE_NOW } from "@/app/lib/v2/fixtures/sample-base";
import { buildCalendarView } from "@/app/lib/v2/view/calendar";
import { CalendarPane } from "@/app/v2/_components/calendar/calendar-pane";
import { DayProvider, useDay } from "@/app/v2/_components/day-provider";
import { TICK_MS, movedOn, nowFlagIsLive } from "@/app/v2/_desk/use-now";

const nowLine = () => document.querySelector<HTMLElement>(".v2-cal-now");
const nowText = () => nowLine()?.textContent ?? null;
const nowAt = () => nowLine()?.style.getPropertyValue("--v2-cal-at") ?? null;

function setSearch(search: string) {
  window.history.replaceState(null, "", `/v2/desk${search}`);
}

function pane(liveClock?: boolean) {
  return render(
    createElement(CalendarPane, {
      data: sampleWeek(null),
      planned: [],
      basePath: "/v2/desk",
      ...(liveClock === undefined ? {} : { liveClock }),
    }),
  );
}

function minutesPass(minutes: number) {
  act(() => {
    vi.advanceTimersByTime(minutes * TICK_MS);
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  // The real time of day must not matter: put the machine's clock somewhere
  // far from the sample's day, at an hour outside the drawn window.
  vi.setSystemTime(new Date("2031-01-02T03:04:05Z"));
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  setSearch("");
});

describe("on the sample, without the flag", () => {
  test("the line stays at 10:20 however long the page is open", () => {
    setSearch("");
    pane();
    expect(nowText()).toBe("Now 10:20");
    const at = nowAt();
    minutesPass(90);
    expect(nowText()).toBe("Now 10:20");
    expect(nowAt()).toBe(at);
  });

  test("showing the page again does not move it either", () => {
    setSearch("");
    pane();
    minutesPass(5);
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(nowText()).toBe("Now 10:20");
  });

  test("a flag with any other value is not the flag", () => {
    expect(nowFlagIsLive("?now=live")).toBe(true);
    expect(nowFlagIsLive("?week=2026-04-13&now=live")).toBe(true);
    expect(nowFlagIsLive("?now=Live")).toBe(false);
    expect(nowFlagIsLive("?now=1")).toBe(false);
    expect(nowFlagIsLive("?now")).toBe(false);
    expect(nowFlagIsLive("")).toBe(false);
  });
});

describe("on the sample, with ?now=live", () => {
  test("the first render is still 10:20, so the server's HTML and the browser agree", () => {
    setSearch("?now=live");
    pane();
    expect(nowText()).toBe("Now 10:20");
  });

  test("the line moves within 60 s, with no reload, from 10:20 and not from the real time", () => {
    setSearch("?now=live");
    pane();
    const before = Number(nowAt());
    minutesPass(1);
    expect(nowText()).toBe("Now 10:21");
    const after = Number(nowAt());
    expect(after).toBeGreaterThan(before);
    // One minute of a 08:00 to midnight window... or of whatever the view drew.
    const view = buildCalendarView(sampleWeek(null), []);
    expect(after - before).toBeCloseTo(1 / (view.toMinute - view.fromMinute), 10);
    minutesPass(59);
    expect(nowText()).toBe("Now 11:20");
  });

  test("showing the page again catches up at once, without waiting for the next tick", () => {
    setSearch("?now=live");
    pane();
    // A throttled tab: the clock runs on, the timer does not fire.
    act(() => {
      vi.setSystemTime(Date.now() + 37 * 60_000 + 30_000);
    });
    expect(nowText()).toBe("Now 10:20");
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(nowText()).toBe("Now 10:57");
  });

  test("the timer is gone once the pane is", () => {
    setSearch("?now=live");
    const { unmount } = pane();
    expect(vi.getTimerCount()).toBeGreaterThan(0);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("a source that reads the real clock", () => {
  test("ticks without the flag", () => {
    setSearch("");
    pane(true);
    minutesPass(2);
    expect(nowText()).toBe("Now 10:22");
  });
});

describe("the day's clock label", () => {
  function Probe() {
    const { clock, view } = useDay();
    return createElement("p", { "data-clock": clock, "data-lit": view.litStopId ?? "" });
  }
  // The provider's children go in as createElement's third argument; the
  // props type asks for them, so the call is made through a looser type, as
  // v2-day-provider.test.ts does.
  const day = (data: ReturnType<typeof sampleDay>) =>
    createElement(
      DayProvider as ComponentType<{ data: ReturnType<typeof sampleDay> }>,
      { data },
      createElement(Probe),
    );
  const probe = () => document.querySelector<HTMLElement>("[data-clock]") as HTMLElement;

  test("runs with the calendar under the flag, and the plan does not move", () => {
    setSearch("?now=live");
    const data = sampleDay();
    render(day(data));
    const lit = probe().dataset.lit;
    expect(probe().dataset.clock).toBe("10:20");
    minutesPass(3);
    expect(probe().dataset.clock).toBe("10:23");
    expect(probe().dataset.lit).toBe(lit);
  });

  test("stays at 10:20 without it", () => {
    setSearch("");
    render(day(sampleDay()));
    minutesPass(3);
    expect(probe().dataset.clock).toBe("10:20");
  });
});

describe("movedOn", () => {
  test("keeps the base's own offset and whole seconds", () => {
    const base = SAMPLE_NOW;
    const ms = Date.parse(base);
    expect(movedOn(base, ms, 0)).toBe(base);
    expect(movedOn(base, ms, 61_999)).toBe(base.replace("10:20:00", "10:21:01"));
    expect(Date.parse(movedOn(base, ms, 61_999))).toBe(ms + 61_000);
  });

  test("crosses midnight in the base's zone, not in UTC", () => {
    const base = "2026-04-15T23:59:30-07:00";
    expect(movedOn(base, Date.parse(base), 60_000)).toBe("2026-04-16T00:00:30-07:00");
  });

  test("a UTC base stays UTC, and time never runs backwards", () => {
    const base = "2026-04-15T10:00:00Z";
    expect(movedOn(base, Date.parse(base), 90_000)).toBe("2026-04-15T10:01:30Z");
    expect(movedOn(base, Date.parse(base), -5_000)).toBe(base);
  });
});
