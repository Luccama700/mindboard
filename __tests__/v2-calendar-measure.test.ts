// Stage 1, lane A: the one number the calendar measures, the height of an hour.
//
// The overlap columns used to be dealt as if every hour were drawn at the
// thinnest 28 px, so back to back half hour meetings that touch nothing on a
// tall pane were split into two half width columns (23 Dec review). The grid
// now reports the height of its hour lines, and the pane hands it to the view.
//
// jsdom lays nothing out, so the box's height is stubbed; with no stub it is 0,
// which must leave the cautious deal in place.

import { createElement } from "react";

import { act, cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";

import type { CalEvent } from "@/app/lib/v2/calendar/types";
import { parseRules } from "@/app/lib/v2/rules";
import { calendarScreenData } from "@/app/lib/v2/view/calendar";
import { CalendarPane } from "@/app/v2/_components/calendar/calendar-pane";

const ZONE = "America/Phoenix";
const WEDNESDAY = "2026-04-15";
const at = (hhmm: string) => `${WEDNESDAY}T${hhmm}:00-07:00`;

function event(id: string, start: string, end: string): CalEvent {
  return {
    id,
    calendarId: "cal-a",
    title: `Event ${id}`,
    allDay: false,
    start: at(start),
    end: at(end),
    location: null,
    etag: null,
    editable: false,
    recurring: false,
  };
}

const data = calendarScreenData({
  timeZone: ZONE,
  now: at("10:20"),
  rules: parseRules({
    timeZone: ZONE,
    wakeByWeekday: ["08:30", "08:30", "08:30", "08:30", "08:30", "08:30", "08:30"],
    lightsOut: "23:30",
    noFocusBefore: "09:00",
  }),
  events: [
    event("a", "09:00", "09:30"),
    event("b", "09:30", "10:00"),
    event("c", "10:00", "10:30"),
  ],
  calendars: [{ id: "cal-a", label: "Studio", color: "#3b82f6", writable: false }],
  range: { from: "2026-04-13", to: "2026-04-19" },
  wanted: WEDNESDAY,
  weekParam: null,
});

/** 08:00 to midnight: sixteen hours. */
const HOURS = 16;

/**
 * Every hour-lines box is this tall, as a browser would lay it out. One px is
 * added because the grid takes one off `clientHeight` (it is rounded).
 */
function linesAre(height: () => number) {
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockImplementation(function (
    this: HTMLElement,
  ) {
    return this.classList.contains("v2-cal-lines") ? height() + 1 : 0;
  });
}

/** The column count each of Wednesday's grid chips is drawn with. */
function counts(): string[] {
  const list = document.querySelector(`.v2-cal-grid ul[aria-label*="Wednesday"]`);
  return Array.from(list?.querySelectorAll<HTMLElement>(".v2-cal-chip") ?? []).map(
    (chip) => chip.style.getPropertyValue("--v2-cal-n"),
  );
}

const pane = () =>
  render(createElement(CalendarPane, { data, planned: [], basePath: "/v2/week" }));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("the grid deals on the hour it is drawn at", () => {
  test("with nothing measured (no layout), back to back chips go side by side", () => {
    pane();
    expect(counts()).toEqual(["2", "2", "2"]);
  });

  test("at 50 px an hour they keep the full width", () => {
    linesAre(() => HOURS * 50);
    pane();
    expect(counts()).toEqual(["1", "1", "1"]);
  });

  test("a resize down to the thinnest hour splits them again, and back up joins them", () => {
    let height = HOURS * 50;
    linesAre(() => height);
    const observers: Array<{ cb: ResizeObserverCallback; el: Element | null }> = [];
    vi.stubGlobal(
      "ResizeObserver",
      class {
        entry: { cb: ResizeObserverCallback; el: Element | null };
        constructor(cb: ResizeObserverCallback) {
          this.entry = { cb, el: null };
          observers.push(this.entry);
        }
        observe(el: Element) {
          this.entry.el = el;
        }
        unobserve() {}
        disconnect() {
          this.entry.el = null;
        }
      },
    );
    const resize = (next: number) => {
      height = next;
      act(() => {
        for (const { cb, el } of observers) {
          // What a browser hands over is not read, so nothing is handed over.
          if (el !== null) cb([], {} as ResizeObserver);
        }
      });
    };
    pane();
    expect(counts()).toEqual(["1", "1", "1"]);
    resize(HOURS * 28);
    expect(counts()).toEqual(["2", "2", "2"]);
    resize(HOURS * 60);
    expect(counts()).toEqual(["1", "1", "1"]);
    // A hidden grid (the agenda is showing) measures 0 and changes nothing.
    resize(-1);
    expect(counts()).toEqual(["1", "1", "1"]);
  });
});
