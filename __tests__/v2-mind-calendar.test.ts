// Task G: the calendar honours the Mind. A concern in focus lights its group's
// blocks and dims every other group's, by calendar id only; room view hides
// the titles of blocks on a calendar the Mind keeps private, everywhere the
// calendar draws them.

import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, test } from "vitest";

import { sampleDesk } from "@/app/lib/v2/fixtures/sample-desk";
import { sampleMind } from "@/app/lib/v2/fixtures/sample-mind";
import type { MindSet } from "@/app/lib/v2/mind/types";
import { EMPTY_TILE_SET } from "@/app/lib/v2/tiles";
import { focusMark } from "@/app/v2/_components/calendar/calendar-chip";
import { ROOM_PRIVATE } from "@/app/lib/v2/view/room";
import { focusCalendars, focusTasks, groupsOfTask, privateCalendars } from "@/app/v2/_components/mind/calendar-marks";
import { ROOM_STORAGE_KEY } from "@/app/v2/_components/mind/context";
import { MIND_COPY } from "@/app/v2/_components/mind/copy";
import { DeskClient } from "@/app/v2/_desk/desk-client";

const POTTERY = "concern:Projects/Pottery class.md";

function stubMedia(width: number) {
  const matchMedia = (query: string): MediaQueryList => {
    const min = Number(/min-width:\s*(\d+)px/.exec(query)?.[1] ?? Number.NaN);
    return {
      media: query,
      matches: width >= min,
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => true,
    } as unknown as MediaQueryList;
  };
  Object.defineProperty(window, "matchMedia", { value: matchMedia, configurable: true, writable: true });
}

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

describe("the marks, worked out by data", () => {
  const data = sampleMind();

  test("a focus lights its groups' calendars and dims the other groups'", () => {
    expect(focusCalendars(["g-pottery"], data)).toEqual({ lit: ["campus-sample"], dim: ["shift-sample"] });
    expect(focusCalendars(["g-zine"], data)).toEqual({ lit: ["shift-sample"], dim: ["campus-sample"] });
    // A group with no calendar lights nothing and dims every calendar a group carries.
    expect(focusCalendars(["g-move"], data)).toEqual({ lit: [], dim: ["campus-sample", "shift-sample"] });
  });

  test("a block is lit, dimmed or neutral, never matched by its title", () => {
    const focus = { path: "Projects/Pottery class.md", groups: ["g-pottery"], calendars: focusCalendars(["g-pottery"], data) };
    expect(focusMark(focus, "campus-sample")).toBe("lit");
    expect(focusMark(focus, "shift-sample")).toBe("dim");
    // A calendar no group carries stays neutral, and so does a planned block
    // whose task the focus does not know.
    expect(focusMark(focus, "term-sample")).toBeUndefined();
    expect(focusMark(focus, null)).toBeUndefined();
    expect(focusMark(null, "campus-sample")).toBeUndefined();
    // A focus from before calendars were carried changes nothing.
    expect(focusMark({ path: "x", groups: ["g-pottery"] }, "campus-sample")).toBeUndefined();
  });

  test("a task belongs to the group whose next task it is, else to the one its tag names", () => {
    const tags = { "t-x": { label: "Zine", color: "#fff" }, "t-y": { label: "Twin", color: "#fff" }, "t-z": { label: "Nobody", color: "#fff" } };
    const zine = data.groups.find((group) => group.id === "g-zine");
    const named = {
      ...data,
      groups: [
        ...data.groups.map((group) => (group.id === "g-zine" ? { ...group, name: "Zine" } : group)),
        { ...zine!, id: "g-twin-1", name: "Twin", nextTaskId: null },
        { ...zine!, id: "g-twin-2", name: "Twin", nextTaskId: null },
      ],
    };
    expect(groupsOfTask("t-glaze", named, tags)).toEqual(["g-pottery"]);
    expect(groupsOfTask("t-x", named, tags)).toEqual(["g-zine"]);
    expect(groupsOfTask("t-z", named, tags)).toEqual([]);
    expect(groupsOfTask("toString", named, tags)).toEqual([]);
    const marks = focusTasks(["g-zine", "g-twin-1"], named, tags);
    expect(marks.lit).toEqual(["t-x"]);
    expect(marks.dim).toContain("t-glaze");
    // Two groups of one name: a focus cannot say which, so it says nothing.
    expect([...marks.lit, ...marks.dim]).not.toContain("t-y");
    const focus = { path: "x", groups: ["g-zine"], tasks: marks };
    expect(focusMark(focus, null, "t-x")).toBe("lit");
    expect(focusMark(focus, null, "t-glaze")).toBe("dim");
    expect(focusMark(focus, null, "t-y")).toBeUndefined();
  });

  test("the sample keeps no calendar private: its private region holds people with no calendar", () => {
    expect(privateCalendars(data.initial as MindSet, data)).toEqual([]);
  });

  test("a concern moved into a private region makes its group's calendar private", () => {
    const set = privatePottery();
    expect(privateCalendars(set, data)).toEqual(["campus-sample"]);
    // As does a group card of its own there.
    const withGroup: MindSet = {
      ...set,
      cards: [...set.cards, { id: "group:g-zine", ref: { kind: "group", id: "g-zine" }, region: "people", index: 9, size: 1, placedBy: "user" }],
    };
    expect(privateCalendars(withGroup, data)).toEqual(["campus-sample", "shift-sample"]);
  });
});

/** The sample board with Pottery class moved into the private people region. */
function privatePottery(): MindSet {
  const set = sampleMind().initial as MindSet;
  return {
    ...set,
    cards: set.cards.map((card) => (card.id === POTTERY ? { ...card, region: "people", index: 5 } : card)),
  };
}

function drawDesk(mind = sampleMind()) {
  stubMedia(2000);
  return render(createElement(DeskClient, { data: { ...sampleDesk(null), mind }, initial: EMPTY_TILE_SET, date: null }));
}

const plannedMark = (container: HTMLElement, title: string) =>
  [...container.querySelectorAll<HTMLElement>(".v2-cal-grid .v2-cal-chip[data-kind='planned']")].find((chip) =>
    chip.querySelector(".v2-cal-chip-title")?.textContent?.includes(title),
  )?.dataset.focus;

const chips = (container: HTMLElement) =>
  [...container.querySelectorAll<HTMLElement>(".v2-cal-grid .v2-cal-chip[data-kind='event']")];

describe("on the desk", () => {
  test("focusing Pottery class lights the campus blocks and dims the shift; Escape clears it", () => {
    const { container } = drawDesk();
    const card = container.querySelector<HTMLElement>(`[data-mind-card="${POTTERY}"]`) as HTMLElement;
    expect(card).not.toBeNull();
    expect(chips(container).some((chip) => chip.hasAttribute("data-focus"))).toBe(false);
    act(() => {
      card.focus();
      fireEvent.keyDown(card, { key: "Enter" });
    });
    const marks = chips(container).map((chip) => [chip.querySelector(".v2-cal-chip-title")?.textContent, chip.dataset.focus]);
    expect(marks.length).toBeGreaterThan(0);
    const lit = marks.filter(([, mark]) => mark === "lit");
    const dim = marks.filter(([, mark]) => mark === "dim");
    expect(lit.length).toBeGreaterThan(0);
    expect(dim.map(([title]) => title)).toContain("Print shop shift");
    // A planned block follows its task's group: Field notes is another concern's.
    expect(plannedMark(container, "Field notes writeup")).toBe("dim");
    act(() => {
      fireEvent.keyDown(card, { key: "Escape" });
    });
    expect(chips(container).some((chip) => chip.hasAttribute("data-focus"))).toBe(false);
  });

  test("focusing Field notes lights the block planned for its task", () => {
    const { container } = drawDesk();
    const card = container.querySelector<HTMLElement>(`[data-mind-card="concern:Topics/Field notes.md"]`) as HTMLElement;
    expect(plannedMark(container, "Field notes writeup")).toBeUndefined();
    act(() => {
      card.focus();
      fireEvent.keyDown(card, { key: "Enter" });
    });
    expect(plannedMark(container, "Field notes writeup")).toBe("lit");
    expect(plannedMark(container, "Stretch for ten minutes")).toBe("dim");
  });

  test("a block planned for a task its group's tag names follows the card too", () => {
    stubMedia(2000);
    const desk = sampleDesk(null);
    const mind = sampleMind();
    const groups = mind.groups.map((group) => (group.id === "g-fieldwork" ? { ...group, nextTaskId: null, name: "Fieldwork" } : group));
    const today = { ...desk.today, tags: { "t-essay": { label: "Fieldwork", color: "#7C9BFF" } } };
    const { container } = render(
      createElement(DeskClient, { data: { ...desk, today, mind: { ...mind, groups } }, initial: EMPTY_TILE_SET, date: null }),
    );
    act(() => void fireEvent.click(container.querySelector(`[data-mind-card="concern:Topics/Field notes.md"]`) as HTMLElement));
    expect(plannedMark(container, "Field notes writeup")).toBe("lit");
  });

  test("a focus ends with its card: once it is muted the board and the calendar light up again", () => {
    const { container } = drawDesk();
    const pottery = () => container.querySelector<HTMLElement>(`[data-mind-card="${POTTERY}"]`);
    act(() => void fireEvent.click(pottery() as HTMLElement));
    expect(container.querySelectorAll("[data-dimmed]").length).toBeGreaterThan(0);
    expect(container.querySelectorAll(".v2-cal-chip[data-focus]").length).toBeGreaterThan(0);
    act(() => void fireEvent.click(pottery()?.querySelector(".v2-mind-more") as HTMLElement));
    const mute = [...(pottery()?.querySelectorAll<HTMLElement>("[role='menuitem']") ?? [])].find((item) => item.textContent === MIND_COPY.mute);
    act(() => void fireEvent.click(mute as HTMLElement));
    expect(pottery()).toBeNull();
    expect(container.querySelectorAll("[data-dimmed]")).toHaveLength(0);
    expect(container.querySelectorAll(".v2-cal-chip[data-focus]")).toHaveLength(0);
  });

  test("a focus on a card room view hides ends when room view starts", () => {
    const { container } = drawDesk({ ...sampleMind(), initial: privatePottery() });
    act(() => void fireEvent.click(container.querySelector("[data-mind-region='people'] .v2-mind-link-button") as HTMLElement));
    act(() => void fireEvent.click(container.querySelector(`[data-mind-card="${POTTERY}"]`) as HTMLElement));
    expect(container.querySelectorAll("[data-dimmed]").length).toBeGreaterThan(0);
    act(() => void fireEvent.click(container.querySelector("[data-mind-room]") as HTMLElement));
    expect(container.querySelectorAll("[data-dimmed]")).toHaveLength(0);
  });

  test("a focus follows new data: a task that came with a refresh lights with its card", () => {
    stubMedia(2000);
    const desk = sampleDesk(null);
    const mind = sampleMind();
    const before = mind.groups.map((group) => (group.id === "g-fieldwork" ? { ...group, nextTaskId: null } : group));
    const at = (groups: typeof mind.groups) =>
      createElement(DeskClient, {
        data: { ...desk, today: { ...desk.today, tags: {} }, mind: { ...mind, groups } }, initial: EMPTY_TILE_SET, date: null,
      });
    const { container, rerender } = render(at(before));
    act(() => void fireEvent.click(container.querySelector(`[data-mind-card="concern:Topics/Field notes.md"]`) as HTMLElement));
    expect(plannedMark(container, "Field notes writeup")).toBeUndefined();
    rerender(at(mind.groups));
    expect(plannedMark(container, "Field notes writeup")).toBe("lit");
  });

  test("room view: no title of a private calendar's block is anywhere in the calendar, and the one word is", () => {
    const data = sampleMind();
    const mind = { ...data, initial: privatePottery() };
    // The titles on the campus calendar this week, as the source has them.
    const week = sampleDesk(null).today.calendar;
    const privateTitles = new Set(
      (week?.events ?? []).filter((event) => event.calendarId === "campus-sample").map((event) => event.title),
    );
    expect(privateTitles.size).toBeGreaterThan(0);

    const open = drawDesk(mind).container;
    const openText = (open.querySelector(".v2-cal") as HTMLElement).innerHTML;
    expect([...privateTitles].some((title) => openText.includes(title))).toBe(true);
    cleanup();

    window.localStorage.setItem(ROOM_STORAGE_KEY, "1");
    const room = drawDesk(mind).container;
    const calendar = room.querySelector(".v2-cal") as HTMLElement;
    // innerHTML, so the tooltips and the screen reader's hidden lists count too.
    const html = calendar.innerHTML;
    for (const title of privateTitles) expect(html.includes(title), title).toBe(false);
    expect(calendar.textContent).toContain(ROOM_PRIVATE);
    // A block on a calendar the Mind does not keep private keeps its title.
    expect(calendar.textContent).toContain("Print shop shift");
  });

  test("room view: a planned block for a private group's task is not named", () => {
    const set = sampleMind().initial as MindSet;
    const FIELD = "concern:Topics/Field notes.md";
    expect(set.cards.some((card) => card.id === FIELD)).toBe(true);
    const mind = {
      ...sampleMind(),
      initial: { ...set, cards: set.cards.map((card) => (card.id === FIELD ? { ...card, region: "people", index: 5 } : card)) },
    };
    const open = drawDesk(mind).container;
    expect((open.querySelector(".v2-cal") as HTMLElement).innerHTML).toContain("Field notes writeup");
    cleanup();
    window.localStorage.setItem(ROOM_STORAGE_KEY, "1");
    const room = drawDesk(mind).container;
    const html = (room.querySelector(".v2-cal") as HTMLElement).innerHTML;
    expect(html.includes("Field notes writeup")).toBe(false);
    // Another planned block keeps its title.
    expect(html).toContain("Stretch for ten minutes");
  });
});
