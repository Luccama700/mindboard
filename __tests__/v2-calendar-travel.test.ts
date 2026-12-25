// The calendar away from home. An account whose events were made in Vancouver,
// read in Sao Paulo (five hours ahead in winter): which day an event is on,
// where the now line sits, which day is marked today, and that an all day event
// never moves. Invented events only.

import { describe, expect, test } from "vitest";

import { sampleRules } from "@/app/lib/v2/fixtures/sample-base";
import { planningDate } from "@/app/lib/v2/plan/day";
import { planDay } from "@/app/lib/v2/plan/planner";
import type { CalEvent } from "@/app/lib/v2/calendar/types";
import { buildCalendarView, calendarScreenData } from "@/app/lib/v2/view/calendar";

// Vancouver's coast, by a name whose winter hour every runtime agrees on:
// Vancouver itself stopped changing its clocks in 2026, and older zone data (this
// machine's included) does not know.
const HOME = "America/Los_Angeles";
const AWAY = "America/Sao_Paulo";
const CAL = { id: "cal", label: "Things", color: "#7C9BFF", writable: false };

function timed(id: string, start: string, end: string): CalEvent {
  return { id, calendarId: "cal", title: id, allDay: false, start, end, location: null, etag: null, editable: false, recurring: false };
}
function allDay(id: string, start: string, end: string): CalEvent {
  return { ...timed(id, start, end), allDay: true };
}

const EVENTS = [
  // 20:30 to 22:00 on the 25th in Vancouver: past midnight in Sao Paulo.
  timed("late call", "2020-12-25T20:30:00-08:00", "2020-12-25T22:00:00-08:00"),
  // 18:00 to 20:00 in Vancouver: 23:00 to 01:00 in Sao Paulo, across midnight.
  timed("film", "2020-12-26T18:00:00-08:00", "2020-12-26T20:00:00-08:00"),
  allDay("holiday", "2020-12-25", "2020-12-26"),
  allDay("trip", "2020-12-24", "2021-01-10"),
];

function weekIn(timeZone: string, now: string, weekParam: string | null = null) {
  const rules = { ...sampleRules(), timeZone };
  const wanted = planningDate(now, rules);
  const data = calendarScreenData({
    timeZone,
    now,
    rules,
    events: EVENTS,
    calendars: [CAL],
    range: { from: "2020-12-14", to: "2021-01-31" },
    wanted,
    weekParam,
  });
  return { data, wanted, view: buildCalendarView(data, []) };
}

const on = (view: ReturnType<typeof weekIn>["view"], date: string) => {
  const day = view.days.find((entry) => entry.date === date);
  if (day === undefined) throw new Error(`no ${date}`);
  return day;
};

describe("a week read in another zone", () => {
  test("a timed event is on the day, and at the time, of the zone it is read in", () => {
    const home = weekIn(HOME, "2020-12-25T12:00:00-08:00").view;
    expect(on(home, "2020-12-25").chips.map((chip) => [chip.title, chip.time])).toEqual([["late call", "20:30 to 22:00"]]);

    const away = weekIn(AWAY, "2020-12-25T12:00:00-03:00").view;
    expect(on(away, "2020-12-25").chips).toEqual([]);
    expect(on(away, "2020-12-26").chips.map((chip) => [chip.title, chip.time])).toEqual([
      ["late call", "01:30 to 03:00"],
      ["film", "23:00 to 01:00"],
    ]);
    expect(on(away, "2020-12-26").chips[1].continuesAfter).toBe(true);
    expect(on(away, "2020-12-27").chips.map((chip) => [chip.title, chip.continuesBefore])).toEqual([["film", true]]);
  });

  test("an all day event keeps its dates in every zone, across the new year too", () => {
    for (const zone of [HOME, AWAY, "Asia/Tokyo", "Pacific/Auckland"]) {
      const { view } = weekIn(zone, "2020-12-25T15:00:00Z", "2020-12-25");
      expect(view.days.filter((day) => day.allDay.includes("holiday")).map((day) => day.date), zone).toEqual(["2020-12-25"]);
      expect(view.days.filter((day) => day.allDay.includes("trip")).map((day) => day.date), zone).toEqual([
        "2020-12-24", "2020-12-25", "2020-12-26", "2020-12-27",
      ]);
      const last = weekIn(zone, "2020-12-25T15:00:00Z", "2021-01-08").view;
      expect(last.days.filter((day) => day.allDay.includes("trip")).at(-1)?.date, zone).toBe("2021-01-09");
    }
  });

  test("the now line is the wall clock of the zone, on that zone's day", () => {
    const at = "2020-12-25T23:30:00Z"; // 15:30 in Vancouver, 20:30 in Sao Paulo
    const home = weekIn(HOME, at).view;
    const away = weekIn(AWAY, at).view;
    expect([home.nowLabel, away.nowLabel]).toEqual(["15:30", "20:30"]);
    const place = (view: typeof home, minute: number) => (minute - view.fromMinute) / (view.toMinute - view.fromMinute);
    expect(home.nowTop).toBeCloseTo(place(home, 15 * 60 + 30), 6);
    expect(away.nowTop).toBeCloseTo(place(away, 20 * 60 + 30), 6);
  });

  test("today turns over at the end of the day being lived in, not five hours later", () => {
    // 08:30 on the 26th in Sao Paulo is 03:30 on the 26th in Vancouver.
    const away = weekIn(AWAY, "2020-12-26T08:30:00-03:00");
    expect(away.wanted).toBe("2020-12-26");
    expect(away.view.days.find((day) => day.isToday)?.date).toBe("2020-12-26");
    expect(away.view.nowTop).not.toBeNull();
    // 02:30 in Sao Paulo is 21:30 the evening before in Vancouver: read there,
    // the day would still be the 25th well into the night here.
    expect(weekIn(HOME, "2020-12-26T02:30:00-03:00").wanted).toBe("2020-12-25");
  });

  test("the planner's day runs on the zone's own clock", () => {
    const rules = { ...sampleRules(), timeZone: AWAY };
    const plan = planDay({
      date: "2020-12-26",
      now: "2020-12-26T06:00:00-03:00",
      rules,
      energy: null,
      mode: "normal",
      fixed: [],
      candidates: [
        { id: "t", title: "Sort the photos", lane: null, kind: "step", due: null, hard: false, minutes: 50, energyCost: 2, expiresAt: null, pinned: false, earlyTouchDone: false },
      ],
      week: { capHoursElsewhere: 0, incomeHoursElsewhere: 0, gymSessionsDone: 0 },
      existing: [],
    });
    expect(plan.blocks.length).toBeGreaterThan(0);
    const [hour] = rules.noFocusBefore.split(":").map(Number);
    for (const block of plan.blocks) {
      expect(block.start).toMatch(/-03:00$/);
      expect(block.start.slice(0, 10)).toBe("2020-12-26");
      expect(Number(block.start.slice(11, 13))).toBeGreaterThanOrEqual(hour);
    }
  });
});

describe("the heading says the days on screen", () => {
  test("the week, and the near days alone for the three day layout", () => {
    const { view } = weekIn(AWAY, "2020-12-24T12:00:00-03:00");
    expect(view.weekLabel).toBe("21 to 27 December");
    expect(view.nearLabel).toBe("24 to 26 December");
    // A Sunday is pulled back so that all three days are in the week.
    expect(weekIn(AWAY, "2020-12-27T12:00:00-03:00").view.nearLabel).toBe("25 to 27 December");
    // Another week shows its first three days, and says so over a month end.
    expect(weekIn(AWAY, "2020-12-24T12:00:00-03:00", "2020-12-30").view.nearLabel).toBe("28 to 30 December");
    // Over the new year.
    const eve = weekIn(AWAY, "2020-12-31T12:00:00-03:00").view;
    expect(eve.nearLabel).toBe("31 December 2020 to 2 January 2021");
    expect(eve.weekLabel).toBe("28 December 2020 to 3 January 2021");
  });
});
