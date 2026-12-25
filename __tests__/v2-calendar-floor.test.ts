// Stage 1, lane A: the calendar's window and its chip floor.
//
// Two complaints from 18 Nov. The week was "really squished" because one event
// running past midnight pulled all seven columns back to 00:00, and short
// blocks drew as slivers 8 to 15 px tall with their titles cut off. So the grid
// is 08:00 to midnight and events do not stretch it, and every chip is drawn at
// least 22 px tall, with the overlap columns dealt on that drawn height so a
// grown chip never paints over the next one in its column.
//
// jsdom lays nothing out, so the no-overlap rule is checked on the view's own
// numbers at the thinnest hour the stylesheet allows, the scale at which 22 px
// stands for the most time. The stylesheet's numbers are read with postcss and
// pinned to the view's constants, so the two cannot drift apart.

import { readFileSync } from "node:fs";
import path from "node:path";

import postcss, { type Rule } from "postcss";
import { describe, expect, test } from "vitest";

import { sampleWeek } from "@/app/lib/v2/fixtures/sample-week";
import { parseRules } from "@/app/lib/v2/rules";
import type { CalEvent } from "@/app/lib/v2/calendar/types";
import {
  CALENDAR_FROM_MINUTE,
  CALENDAR_TO_MINUTE,
  CHIP_FLOOR_MINUTES,
  CHIP_LIFT_MINUTES,
  CHIP_MIN_PX,
  HOUR_MIN_PX,
  buildCalendarView,
  calendarScreenData,
  chipFloorMinutes,
  chipLiftMinutes,
  dealtHourPx,
  type CalendarChip,
  type PlannedBlock,
} from "@/app/lib/v2/view/calendar";
import type { ScreenCalendar } from "@/app/lib/v2/view/screen-data";

const ROOT = path.resolve(__dirname, "..");
const ZONE = "America/Phoenix"; // no daylight saving, so every day has 24 hours
const OFFSET = "-07:00";
const WEEK = ["2026-04-13", "2026-04-14", "2026-04-15", "2026-04-16", "2026-04-17", "2026-04-18", "2026-04-19"];
const WEDNESDAY = WEEK[2];
const THURSDAY = WEEK[3];
const CALENDARS: ScreenCalendar[] = [{ id: "cal-a", label: "Studio", color: "#3b82f6", writable: false }];

const at = (hhmm: string, date = WEDNESDAY) => `${date}T${hhmm}:00${OFFSET}`;

function event(id: string, start: string, end: string): CalEvent {
  return {
    id,
    calendarId: "cal-a",
    title: `Event ${id}`,
    allDay: false,
    start,
    end,
    location: null,
    etag: null,
    editable: false,
    recurring: false,
  };
}

const RULES = new Map<string, ReturnType<typeof parseRules>>();
function rulesFor(wake: string) {
  let rules = RULES.get(wake);
  if (rules === undefined) {
    rules = parseRules({
      timeZone: ZONE,
      wakeByWeekday: [wake, wake, wake, wake, wake, wake, wake],
      lightsOut: "23:30",
      noFocusBefore: "09:00",
    });
    RULES.set(wake, rules);
  }
  return rules;
}

function screen(
  events: CalEvent[],
  wake = "08:30",
  now = at("10:20"),
) {
  return calendarScreenData({
    timeZone: ZONE,
    now,
    rules: rulesFor(wake),
    events,
    calendars: CALENDARS,
    range: { from: WEEK[0], to: WEEK[6] },
    wanted: WEDNESDAY,
    weekParam: null,
  });
}

const chipsOn = (view: ReturnType<typeof buildCalendarView>, date: string) =>
  view.days.find((day) => day.date === date)?.chips ?? [];

// ------------------------------------------------------------------ window

describe("the window", () => {
  test("is 08:00 to midnight on a quiet week", () => {
    const view = buildCalendarView(screen([]), []);
    expect(CALENDAR_FROM_MINUTE).toBe(480);
    expect(CALENDAR_TO_MINUTE).toBe(1440);
    expect(view.fromMinute).toBe(480);
    expect(view.toMinute).toBe(1440);
    expect(view.hours.map((hour) => hour.label)).toEqual(
      Array.from({ length: 16 }, (_, index) => `${String(8 + index).padStart(2, "0")}:00`),
    );
  });

  test("is not pulled back to midnight by an event that ran on from the night before", () => {
    const view = buildCalendarView(
      screen([event("late", at("22:00"), at("02:00", THURSDAY))]),
      [],
    );
    expect(view.fromMinute).toBe(480);
    expect(view.toMinute).toBe(1440);
  });

  test("is not pushed past midnight by the floor on a 23:55 event", () => {
    const view = buildCalendarView(screen([event("last", at("23:55"), at("23:59"))]), []);
    expect(view.toMinute).toBe(1440);
    const [chip] = chipsOn(view, WEDNESDAY);
    expect(chip.top + chip.height).toBeLessThanOrEqual(1);
  });

  test("is not stretched by an early event, which is cut at the top and marked", () => {
    const view = buildCalendarView(screen([event("early", at("06:00"), at("09:00"))]), []);
    expect(view.fromMinute).toBe(480);
    const [chip] = chipsOn(view, WEDNESDAY);
    expect(chip.top).toBe(0);
    expect(chip.continuesBefore).toBe(true);
    expect(chip.height).toBeCloseTo(60 / 960, 10);
    // Its words keep its own times.
    expect(chip.time).toBe("06:00 to 09:00");
  });

  test("starts at the earliest wake when that is before 08:00, so the now line is there", () => {
    const view = buildCalendarView(screen([], "07:30", at("07:45")), []);
    expect(view.fromMinute).toBe(420);
    expect(view.hours[0].label).toBe("07:00");
    expect(view.nowTop).toBeCloseTo(45 / (1440 - 420), 10);
  });

  test("does not start later than 08:00 for a late wake", () => {
    const view = buildCalendarView(screen([], "09:15"), []);
    expect(view.fromMinute).toBe(480);
  });
});

// --------------------------------------------------------- overnight events

describe("an event that runs over midnight", () => {
  const view = buildCalendarView(
    screen([event("night", at("22:00"), at("02:00", THURSDAY))]),
    [],
  );

  test("is cut at midnight on its first day, and says it runs on", () => {
    const [chip] = chipsOn(view, WEDNESDAY);
    expect(chip.continuesAfter).toBe(true);
    expect(chip.top).toBeCloseTo((1320 - 480) / 960, 10);
    expect(chip.top + chip.height).toBeCloseTo(1, 10);
    expect(chip.time).toBe("22:00 to 02:00");
  });

  test("is still on the next morning, as a short chip at the top edge marked as running on", () => {
    const [chip] = chipsOn(view, THURSDAY);
    expect(chip.id).toBe("night");
    expect(chip.top).toBe(0);
    expect(chip.height).toBe(0); // the stylesheet draws it CHIP_MIN_PX tall
    expect(chip.continuesBefore).toBe(true);
  });
});

// ---------------------------------------------------------------- the floor

/** The drawn box of a chip in px, by the stylesheet's own formula. */
function box(chip: CalendarChip, canvas: number) {
  const top = Math.min(chip.top * canvas + 1, canvas - (CHIP_MIN_PX + 1));
  const height = Math.max(CHIP_MIN_PX, chip.height * canvas - 2);
  const left = chip.column / chip.columnCount;
  const right = (chip.column + 1) / chip.columnCount;
  return { top, bottom: top + height, left, right };
}

function overlapping(chips: readonly CalendarChip[], canvas: number): string[] {
  const clashes: string[] = [];
  for (let i = 0; i < chips.length; i += 1) {
    for (let j = i + 1; j < chips.length; j += 1) {
      const a = box(chips[i], canvas);
      const b = box(chips[j], canvas);
      const across = a.left < b.right - 1e-9 && b.left < a.right - 1e-9;
      const down = a.top < b.bottom - 1e-6 && b.top < a.bottom - 1e-6;
      if (across && down) clashes.push(`${chips[i].id} / ${chips[j].id}`);
    }
  }
  return clashes;
}

/** A small seeded generator, so a failure names a seed that repeats. */
function seeded(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

const hhmm = (minute: number) =>
  `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;

describe("the chip floor", () => {
  test("is 22 px, dealt as 48 minutes at the thinnest hour of 28 px", () => {
    expect(CHIP_MIN_PX).toBe(22);
    expect(HOUR_MIN_PX).toBe(28);
    expect(CHIP_FLOOR_MINUTES).toBe(48);
  });

  test("puts the sample's two short blocks side by side instead of stacking slivers", () => {
    // 10:35 for 25 minutes and 11:10 for 10: 15 and 8 px tall before.
    const planned: PlannedBlock[] = [
      { id: "pb-a", title: "Short one", start: at("10:35"), end: at("11:00") },
      { id: "pb-b", title: "Shorter one", start: at("11:10"), end: at("11:20") },
    ];
    const view = buildCalendarView(sampleWeek(null), planned);
    const chips = chipsOn(view, WEDNESDAY).filter((chip) => chip.kind === "planned");
    expect(chips.map((chip) => chip.columnCount)).toEqual([2, 2]);
    expect(new Set(chips.map((chip) => chip.column)).size).toBe(2);
  });

  test("leaves two things far enough apart in one column", () => {
    const view = buildCalendarView(
      screen([event("a", at("09:00"), at("09:15")), event("b", at("10:00"), at("10:15"))]),
      [],
    );
    expect(chipsOn(view, WEDNESDAY).map((chip) => chip.columnCount)).toEqual([1, 1]);
  });

  test("never draws a chip over another at the thinnest hour, over 300 seeded days", () => {
    const failures: string[] = [];
    for (let seed = 1; seed <= 300; seed += 1) {
      const random = seeded(seed);
      const events: CalEvent[] = [];
      const count = 2 + Math.floor(random() * 9);
      for (let index = 0; index < count; index += 1) {
        // Anywhere from 05:00 to 23:55, five minutes to two hours long.
        const start = 300 + Math.floor(random() * 228) * 5;
        const length = 5 + Math.floor(random() * 24) * 5;
        const end = start + length;
        events.push(
          event(
            `e${index}`,
            at(hhmm(start)),
            end >= 1440 ? at(hhmm(end - 1440), THURSDAY) : at(hhmm(end)),
          ),
        );
      }
      const planned: PlannedBlock[] =
        random() < 0.5
          ? []
          : [{ id: "pb", title: "Planned", start: at("11:00"), end: at("11:10") }];
      const view = buildCalendarView(screen(events), planned);
      const canvas = view.hours.length * HOUR_MIN_PX;
      for (const day of view.days) {
        for (const clash of overlapping(day.chips, canvas)) {
          failures.push(`seed ${seed}, ${day.date}: ${clash}`);
        }
        for (const chip of day.chips) {
          const drawn = box(chip, canvas);
          if (drawn.top < 0 || drawn.bottom > canvas + 1e-6) {
            failures.push(`seed ${seed}, ${chip.id} outside the plane`);
          }
        }
      }
    }
    expect(failures).toEqual([]);
  }, 30_000);

  test("still puts things that overlap in time in separate columns", () => {
    const view = buildCalendarView(
      screen([event("a", at("13:00"), at("15:00")), event("b", at("14:00"), at("16:00"))]),
      [],
    );
    const chips = chipsOn(view, WEDNESDAY);
    expect(chips.map((chip) => chip.columnCount)).toEqual([2, 2]);
    expect(chips.map((chip) => chip.column).sort()).toEqual([0, 1]);
  });

  test("keeps the chips in start order for the list a screen reader walks", () => {
    const view = buildCalendarView(
      screen([
        event("c", at("12:00"), at("12:10")),
        event("a", at("09:00"), at("09:10")),
        event("b", at("09:20"), at("09:30")),
      ]),
      [],
    );
    expect(chipsOn(view, WEDNESDAY).map((chip) => chip.id)).toEqual(["a", "b", "c"]);
  });
});

// ----------------------------------------------------------- the stylesheet

describe("the stylesheet holds the same numbers", () => {
  const css = postcss.parse(readFileSync(path.join(ROOT, "app/v2/calendar.css"), "utf8"));
  const declOf = (selector: string, prop: string): string | undefined => {
    let value: string | undefined;
    css.walkRules((rule: Rule) => {
      if (rule.selector !== selector || rule.parent?.type !== "root") return;
      rule.walkDecls(prop, (decl) => {
        value = decl.value;
      });
    });
    return value;
  };

  test("a placed chip is never under CHIP_MIN_PX, and is lifted to fit at the bottom", () => {
    const chip = "[data-v2-root] .v2-cal-col .v2-cal-chip";
    expect(declOf(chip, "height")).toBe(
      `max(${CHIP_MIN_PX}px, calc(var(--v2-cal-span) * 100% - 2px))`,
    );
    expect(declOf(chip, "top")).toBe(
      `min(calc(var(--v2-cal-at) * 100% + 1px), calc(100% - ${CHIP_MIN_PX + 1}px))`,
    );
  });

  test("an hour is never under HOUR_MIN_PX", () => {
    expect(declOf("[data-v2-root] .v2-cal-canvas", "min-height")).toBe(
      `calc(var(--v2-cal-rows) * ${HOUR_MIN_PX}px + var(--v2-cal-inset))`,
    );
  });
});

// ------------------------------------------------- the hour it is drawn at

describe("the deal follows the hour the grid is really drawn at", () => {
  // An ordinary day of back to back meetings (23 Dec review). Dealt on the
  // thinnest hour, each 22 px chip stood for 48 minutes, so these came out as
  // [a 0/2] [b 1/2] [c 0/2] [d 0/2] [e 1/2]: two half width columns on a pane
  // whose hours are 50 px tall, where every chip is 25 px and touches nothing.
  const backToBack = () =>
    screen([
      event("a", at("09:00"), at("09:30")),
      event("b", at("09:30"), at("10:00")),
      event("c", at("10:00"), at("10:30")),
      event("d", at("13:00"), at("13:45")),
      event("e", at("13:45"), at("14:30")),
    ]);
  const deal = (view: ReturnType<typeof buildCalendarView>) =>
    chipsOn(view, WEDNESDAY).map((chip) => `${chip.id}${chip.column}/${chip.columnCount}`);

  test("back to back half hours keep the full width at 50 px an hour", () => {
    const view = buildCalendarView(backToBack(), [], { hourPx: 50 });
    expect(deal(view)).toEqual(["a0/1", "b0/1", "c0/1", "d0/1", "e0/1"]);
  });

  test("the edge is 44 px an hour, where 22 px is exactly 30 minutes", () => {
    // The 2000 x 985 desk measured 44.06 px (23 Dec render), so it is on the
    // full width side by a hair; the 2000 week measured 42.88 and is not. Below
    // 44 px a 30 minute chip grown to 22 px would cross into the next one.
    expect(deal(buildCalendarView(backToBack(), [], { hourPx: 44 }))).toEqual([
      "a0/1",
      "b0/1",
      "c0/1",
      "d0/1",
      "e0/1",
    ]);
    expect(deal(buildCalendarView(backToBack(), [], { hourPx: 43 }))).toEqual([
      "a0/2",
      "b1/2",
      "c0/2",
      "d0/1",
      "e0/1",
    ]);
  });

  test("and still go side by side at the thinnest hour, where 22 px is 48 minutes", () => {
    const thin = buildCalendarView(backToBack(), [], { hourPx: HOUR_MIN_PX });
    expect(deal(thin)).toEqual(["a0/2", "b1/2", "c0/2", "d0/2", "e1/2"]);
    // Before the pane has measured, the deal is the cautious one.
    expect(deal(buildCalendarView(backToBack(), []))).toEqual(deal(thin));
  });

  test("a height that is no measurement is the thinnest hour", () => {
    expect(dealtHourPx(undefined)).toBe(HOUR_MIN_PX);
    expect(dealtHourPx(null)).toBe(HOUR_MIN_PX);
    expect(dealtHourPx(0)).toBe(HOUR_MIN_PX);
    expect(dealtHourPx(Number.NaN)).toBe(HOUR_MIN_PX);
    expect(dealtHourPx(Number.POSITIVE_INFINITY)).toBe(HOUR_MIN_PX);
    expect(dealtHourPx(12)).toBe(HOUR_MIN_PX);
    // Rounded down, so a fraction only makes the deal more cautious.
    expect(dealtHourPx(49.9)).toBe(49);
    expect(chipFloorMinutes()).toBe(CHIP_FLOOR_MINUTES);
    expect(chipLiftMinutes()).toBe(CHIP_LIFT_MINUTES);
    expect(chipFloorMinutes(50)).toBe(27);
    expect(chipLiftMinutes(50)).toBe(29);
  });

  test("two back to back quarter hours still go side by side at 50 px", () => {
    // 12.5 px each: grown to 22 px, the first would paint over the second.
    const view = buildCalendarView(
      screen([event("a", at("09:00"), at("09:15")), event("b", at("09:15"), at("09:30"))]),
      [],
      { hourPx: 50 },
    );
    expect(deal(view)).toEqual(["a0/2", "b1/2"]);
  });

  test("never draws a chip over another at any hour from 28 to 120 px, over 300 seeded days", () => {
    const failures: string[] = [];
    for (let seed = 1; seed <= 300; seed += 1) {
      const random = seeded(seed * 7919);
      const hourPx = HOUR_MIN_PX + random() * (120 - HOUR_MIN_PX);
      const events: CalEvent[] = [];
      const count = 2 + Math.floor(random() * 9);
      for (let index = 0; index < count; index += 1) {
        const start = 300 + Math.floor(random() * 228) * 5;
        const length = 5 + Math.floor(random() * 24) * 5;
        const end = start + length;
        events.push(
          event(
            `e${index}`,
            at(hhmm(start)),
            end >= 1440 ? at(hhmm(end - 1440), THURSDAY) : at(hhmm(end)),
          ),
        );
      }
      const view = buildCalendarView(screen(events), [], { hourPx });
      const canvas = view.hours.length * hourPx;
      for (const day of view.days) {
        for (const clash of overlapping(day.chips, canvas)) {
          failures.push(`seed ${seed} at ${hourPx.toFixed(2)} px, ${day.date}: ${clash}`);
        }
      }
    }
    expect(failures).toEqual([]);
  }, 30_000);
});
