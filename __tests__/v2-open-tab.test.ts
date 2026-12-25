// What a review of the joined desk found in the browser: a second account in a
// tab that is already open, a task with a time of its own in every list and in
// room view, and what a phone's stylesheet has to promise. Invented content only.
//
// jsdom lays nothing out, so the phone's rules are read from the sheets here and
// measured in a real browser before a release.

import { readFileSync } from "node:fs";
import path from "node:path";
import { createElement } from "react";

import { act, cleanup, fireEvent, render } from "@testing-library/react";
import postcss, { type AtRule } from "postcss";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));

import { sampleDesk } from "@/app/lib/v2/fixtures/sample-desk";
import type { PlacedTask } from "@/app/lib/v2/view/screen-data";
import type { CalEvent } from "@/app/lib/v2/calendar/types";
import { TASKS_CALENDAR } from "@/app/lib/v2/view/calendar";
import { EMPTY_TILE_SET, setCurrent } from "@/app/lib/v2/tiles";
import type { DeskScreenData } from "@/app/lib/v2/view/desk-data";
import type { MindScreenData, MindSet } from "@/app/lib/v2/mind/types";
import { TODAY_COPY } from "@/app/lib/v2/view/today";
import { ROOM_STORAGE_KEY } from "@/app/v2/_components/mind/context";
import { DeskClient } from "@/app/v2/_desk/desk-client";

const ROOT = path.resolve(__dirname, "..");

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    writable: true,
    value: (query: string) => ({
      media: query,
      matches: 2000 >= Number(/min-width:\s*(\d+)px/.exec(query)?.[1] ?? Number.NaN),
      addEventListener: () => {},
      removeEventListener: () => {},
    }),
  });
});
afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

const at = (data: DeskScreenData, layout: string) =>
  createElement(DeskClient, { data, initial: setCurrent(EMPTY_TILE_SET, layout), date: null });

/** The sample with every task and event renamed, as another person's day. */
function somebody(account: string, word: string, laterBy = 0): DeskScreenData {
  const base = sampleDesk(null);
  const now = new Date(Date.parse(base.today.input.now) + laterBy).toISOString();
  const input = {
    ...base.today.input,
    now,
    candidates: base.today.input.candidates.map((one) => ({ ...one, id: `${account}-${one.id}`, title: `${word} ${one.id}` })),
    fixed: base.today.input.fixed.map((one) => ({ ...one, title: `${word} ${one.id}` })),
  };
  return {
    ...base,
    account,
    today: { ...base.today, input, tags: {}, calendar: null },
    quests: null,
    money: null,
    // A vault that failed: the Mind cannot be what tells the two apart.
    mind: null,
  };
}

describe("another account signs in while a tab is open", () => {
  test("the tab starts again: no title, block or sentence of the last one is left", () => {
    const view = render(at(somebody("one", "Amber"), "today"));
    const start = [...view.container.querySelectorAll("button")].find((button) => button.textContent === TODAY_COPY.start)!;
    act(() => {
      fireEvent.click(start);
    });
    expect(view.container.innerHTML).toContain(`${TODAY_COPY.acted.started}`);

    // The same account read again keeps the press.
    view.rerender(at(somebody("one", "Amber", 60_000), "today"));
    expect(view.container.innerHTML).toContain(`${TODAY_COPY.acted.started}`);

    view.rerender(at(somebody("two", "Cobalt", 120_000), "today"));
    expect(view.container.innerHTML).toContain("Cobalt");
    expect(view.container.innerHTML).not.toContain("Amber");
  });
});

describe("a task that already has its hour today", () => {
  /** One such task of a group the board keeps private, on the day, in the lists and on the calendar. */
  function withPlaced(): DeskScreenData {
    const base = sampleDesk(null);
    const mind = base.mind as MindScreenData;
    const set = mind.initial as MindSet;
    const card = "concern:Topics/Field notes.md";
    const initial = { ...set, cards: set.cards.map((one) => (one.id === card ? { ...one, region: "people", index: 20 } : one)) };
    const placed: PlacedTask = {
      id: "t-quiet",
      title: "Quiet appointment",
      lane: null,
      kind: "side",
      due: "2026-04-15T07:00:00-07:00",
      until: "2026-04-15T07:30:00-07:00",
      hard: false,
      minutes: 30,
      energyCost: null,
      expiresAt: null,
      pinned: false,
      earlyTouchDone: false,
    };
    const calendar = base.today.calendar!;
    const event: CalEvent = {
      id: "task:t-quiet",
      calendarId: TASKS_CALENDAR,
      title: placed.title,
      allDay: false,
      start: placed.due!,
      end: placed.until,
      location: null,
      etag: null,
      editable: false,
      recurring: false,
    };
    return {
      ...base,
      mind: { ...mind, initial },
      today: { ...base.today, calendar: { ...calendar, events: [...calendar.events, event] }, placed: [placed], groupIds: { "t-quiet": "g-fieldwork" } },
      quests: { ...base.quests!, placed: [placed] },
    };
  }

  test("is in the lists and on the calendar by its name, and by one word in room view when its group is private", () => {
    for (const layout of ["today", "quests", "week"]) {
      window.localStorage.setItem(ROOM_STORAGE_KEY, "0");
      expect(render(at(withPlaced(), layout)).container.innerHTML, layout).toContain("Quiet appointment");
      cleanup();
      window.localStorage.setItem(ROOM_STORAGE_KEY, "1");
      expect(render(at(withPlaced(), layout)).container.innerHTML, layout).not.toContain("Quiet");
      cleanup();
    }
  });
});

describe("the phone's sheets", () => {
  const sheet = (file: string) => postcss.parse(readFileSync(path.join(ROOT, file), "utf8"));
  /** The last value of a property for a selector, inside the at-rule whose params match. */
  function within(file: string, params: RegExp, selector: string, property: string): string | null {
    let found: string | null = null;
    sheet(file).walkRules((rule) => {
      const parent = rule.parent as AtRule | undefined;
      if (parent?.type !== "atrule" || !params.test(parent.params)) return;
      if (!rule.selectors.includes(selector)) return;
      rule.walkDecls(property, (decl) => {
        found = decl.value;
      });
    });
    return found;
  }

  // The names over the list took all of a phone's height with eleven calendars,
  // and the days had what was left: nothing. One scroller now holds both.
  test("the calendar's list of days scrolls with what is over it, so it can never be squeezed out", () => {
    const narrow = /^v2-pane \(width < 504px\)$/;
    const cal = "[data-v2-root] .v2-pane-body > .v2-cal";
    expect(within("app/v2/desk.css", narrow, cal, "height")).toBe("auto");
    expect(within("app/v2/desk.css", narrow, `${cal} > .v2-cal-agenda`, "overflow")).toBe("visible");
    expect(within("app/v2/desk.css", narrow, `${cal} > .v2-cal-agenda`, "flex")).toBe("none");
    // Each chip in the list names its calendar, so the list of names is not needed over it.
    expect(within("app/v2/desk.css", narrow, `${cal} .v2-cal-legend`, "display")).toBe("none");
  });

  test("a phone on its side keeps the list, scrolled with the pane: the hours have no room there", () => {
    const turned = /width < 1024px\) and \(height < 480px/;
    const cal = "[data-v2-root] .v2-desk .v2-pane-body > .v2-cal";
    expect(within("app/v2/_desk/phone/phone.css", turned, cal, "height")).toBe("auto");
    expect(within("app/v2/_desk/phone/phone.css", turned, `${cal} > .v2-cal-grid`, "display")).toBe("none");
    expect(within("app/v2/_desk/phone/phone.css", turned, `${cal} > .v2-cal-agenda`, "display")).toBe("flex");
    expect(within("app/v2/_desk/phone/phone.css", turned, `${cal} > .v2-cal-agenda`, "overflow")).toBe("visible");
  });

  test("the three moves are under the menus, never over them", () => {
    expect(within("app/v2/_desk/phone/phone.css", /^\(width < 1024px\)$/, "[data-v2-root] .v2-desk > .v2-moves", "z-index")).toBe("auto");
  });
});
