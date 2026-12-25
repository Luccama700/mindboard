// Task G: the cross-pane "Plan for" drop, on fixtures. A card held over
// today's hours says where it would be planned; let go, the day plans the
// linked group's next task there, once, as a fixed event and never also as a
// candidate (the double offer sources.ts would otherwise make), and the desk
// says "Sample, not saved". "Not today" and "Finish task" stay refused.
//
// jsdom lays nothing out and has no PointerEvent and no elementFromPoint, so
// the pointer is a MouseEvent subclass, what is under it is stubbed, and the
// day's box is stubbed. Real dragging in a browser waits for Playwright.
//
// EVERYTHING HERE IS INVENTED.

import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, test } from "vitest";

import { TASK_FIXED_PREFIX, fixedTaskId } from "@/app/lib/v2/engine/tick";
import { sampleDay } from "@/app/lib/v2/fixtures/sample-day";
import { sampleDesk } from "@/app/lib/v2/fixtures/sample-desk";
import { sampleMind } from "@/app/lib/v2/fixtures/sample-mind";
import {
  PLANNED_TASK_PREFIX,
  PLAN_FOR_COPY,
  minuteLabel,
  planMinutes,
  snapMinute,
  withPlanFors,
  type PlanFor,
} from "@/app/lib/v2/plan/plan-for";
import { planDay } from "@/app/lib/v2/plan/planner";
import { EMPTY_TILE_SET } from "@/app/lib/v2/tiles";
import { DayProvider, useDay, type DayValue } from "@/app/v2/_components/day-provider";
import { DeskClient } from "@/app/v2/_desk/desk-client";

const POTTERY = "concern:Projects/Pottery class.md";
const GLAZE = "t-glaze";
const GLAZE_TITLE = "Glaze the test tiles";

// ------------------------------------------------------------ the planner

describe("planning a task for a slot", () => {
  const input = sampleDay().input;
  const glaze: PlanFor = { taskId: GLAZE, title: GLAZE_TITLE, date: input.date, minute: 14 * 60, minutes: 50 };

  test("uses the engine's own id for a time blocked task", () => {
    expect(PLANNED_TASK_PREFIX).toBe(TASK_FIXED_PREFIX);
  });

  test("the task is a fixed event once, and no longer a candidate", () => {
    expect(input.candidates.some((candidate) => candidate.id === GLAZE)).toBe(true);
    const planned = withPlanFors(input, [glaze]);
    expect(planned.candidates.some((candidate) => candidate.id === GLAZE)).toBe(false);
    const fixed = planned.fixed.filter((event) => fixedTaskId(event) === GLAZE);
    expect(fixed).toHaveLength(1);
    expect(fixed[0]).toMatchObject({ title: GLAZE_TITLE, allDay: false, calendarId: null, source: "task" });
    expect(Date.parse(fixed[0].end) - Date.parse(fixed[0].start)).toBe(50 * 60_000);
    // 14:00 on the sample day, in the sample's zone.
    expect(fixed[0].start).toMatch(new RegExp(`^${input.date}T14:00:00`));
    // Nothing else changed.
    expect(planned.fixed.length).toBe(input.fixed.length + 1);
    expect(planned.candidates.length).toBe(input.candidates.length - 1);
  });

  test("the planner then plans no block of its own for it", () => {
    const before = planDay(input);
    const after = planDay(withPlanFors({ ...input, existing: before.blocks }, [glaze]));
    expect(after.blocks.filter((block) => block.taskId === GLAZE)).toEqual([]);
  });

  test("planning it again moves it, and is still once", () => {
    const later = { ...glaze, minute: 16 * 60 };
    const planned = withPlanFors(input, [glaze, later]);
    const fixed = planned.fixed.filter((event) => fixedTaskId(event) === GLAZE);
    expect(fixed).toHaveLength(1);
    expect(fixed[0].start).toMatch(/T16:00:00/);
  });

  test("a task the day does not offer changes nothing", () => {
    expect(withPlanFors(input, [{ ...glaze, taskId: "t-nowhere" }])).toBe(input);
    expect(withPlanFors(input, [])).toBe(input);
  });

  test("a slot snaps to the quarter hour and stays inside the day", () => {
    expect(snapMinute(14 * 60 + 7, 480, 1440, 50)).toBe(14 * 60);
    expect(snapMinute(14 * 60 + 8, 480, 1440, 50)).toBe(14 * 60 + 15);
    expect(snapMinute(100, 480, 1440, 50)).toBe(480);
    expect(snapMinute(1439, 480, 1440, 50)).toBe(1440 - 50);
    expect(minuteLabel(9 * 60 + 5)).toBe("09:05");
    expect(planMinutes({ minutes: 50 })).toBe(50);
    expect(planMinutes({ minutes: null })).toBe(25);
  });

  test("the words carry no em or en dash", () => {
    const words = [
      PLAN_FOR_COPY.verb("14:00", 25),
      PLAN_FOR_COPY.done(GLAZE_TITLE, "14:00", 25),
      PLAN_FOR_COPY.noTask,
      PLAN_FOR_COPY.notSample,
      PLAN_FOR_COPY.notToday,
      PLAN_FOR_COPY.finish,
      PLAN_FOR_COPY.notOnDay,
    ];
    for (const text of words) expect(/[\u2013\u2014]/.test(text), text).toBe(false);
  });
});

// ------------------------------------------------------- in the provider

describe("the day provider", () => {
  function mount() {
    const seen: DayValue[] = [];
    const Probe = () => {
      seen.push(useDay());
      return null;
    };
    // DayProvider's props type children as required, so createElement needs them in the props.
    // eslint-disable-next-line react/no-children-prop
    render(createElement(DayProvider, { data: sampleDay(), children: createElement(Probe) }));
    return () => seen[seen.length - 1];
  }

  test("plans a task once, as planned, and never again once it is started", () => {
    const now = mount();
    const date = now().data.input.date;
    const essay = now().plan.blocks.find((block) => block.taskId === "t-essay");
    expect(essay).toBeDefined();
    act(() => now().onStart(essay!.id));
    expect(now().canPlan?.("t-essay")).toBe(false);
    let said: string | null = "unset";
    act(() => {
      said = now().onPlanFor?.({ taskId: "t-essay", title: "Field notes writeup", date, minute: 16 * 60, minutes: 25 }) ?? null;
    });
    expect(said).toBeNull();
    expect(now().planned.filter((block) => block.taskId === "t-essay").length).toBeLessThanOrEqual(1);
    expect(now().planned.some((block) => block.id === `${PLANNED_TASK_PREFIX}t-essay`)).toBe(false);
  });

  test("a planned task is on the calendar's list once, with its task", () => {
    const now = mount();
    const date = now().data.input.date;
    act(() => {
      now().onPlanFor?.({ taskId: GLAZE, title: GLAZE_TITLE, date, minute: 14 * 60, minutes: 50 });
    });
    const glaze = now().planned.filter((block) => block.taskId === GLAZE);
    expect(glaze).toHaveLength(1);
    expect(glaze[0].id).toBe(`${PLANNED_TASK_PREFIX}${GLAZE}`);
  });
});

// ------------------------------------------------------------- on the desk

class FakePointerEvent extends MouseEvent {
  pointerId: number;
  pointerType: string;
  constructor(type: string, init: PointerEventInit = {}) {
    super(type, init);
    this.pointerId = init.pointerId ?? 1;
    this.pointerType = init.pointerType ?? "mouse";
  }
}

let under: Element | null = null;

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
  (window as unknown as { PointerEvent: unknown }).PointerEvent = FakePointerEvent;
  (document as unknown as { elementFromPoint: unknown }).elementFromPoint = () => under;
  window.localStorage.clear();
});

afterEach(() => {
  cleanup();
  under = null;
  window.localStorage.clear();
});

function box(element: Element, rect: { left: number; top: number; width: number; height: number }) {
  element.getBoundingClientRect = () =>
    ({ ...rect, right: rect.left + rect.width, bottom: rect.top + rect.height, x: rect.left, y: rect.top, toJSON() {} }) as DOMRect;
}

const down = (element: Element, x = 0, y = 0) =>
  act(() => {
    fireEvent.pointerDown(element, { pointerId: 7, pointerType: "mouse", clientX: x, clientY: y, button: 0 });
  });
const move = (x: number, y: number, over: Element | null) => {
  under = over;
  act(() => {
    fireEvent.pointerMove(window, { pointerId: 7, pointerType: "mouse", clientX: x, clientY: y });
  });
};
const up = () =>
  act(() => {
    fireEvent.pointerUp(window, { pointerId: 7, pointerType: "mouse" });
  });

function drawDesk(mind = sampleMind()) {
  stubMedia(2000);
  return render(createElement(DeskClient, { data: { ...sampleDesk(null), mind }, initial: EMPTY_TILE_SET, date: null }));
}

/** Today's hours in the grid, given a box 1000 px tall, and the y of a minute in it. */
function today(container: HTMLElement) {
  const plane = container.querySelector<HTMLElement>(".v2-cal-grid .v2-cal-plane[data-plan-date]") as HTMLElement;
  expect(plane).not.toBeNull();
  const from = Number(plane.dataset.planFrom);
  const to = Number(plane.dataset.planTo);
  box(plane, { left: 1200, top: 0, width: 120, height: 1000 });
  return { plane, yOf: (minute: number) => ((minute - from) / (to - from)) * 1000 };
}

const plannedTitles = (container: HTMLElement) =>
  [...container.querySelectorAll(".v2-cal-grid .v2-cal-chip[data-kind='planned'] .v2-cal-chip-title")].map(
    (title) => title.textContent,
  );

describe("the drop on the desk", () => {
  test("only today's hours take a plan", () => {
    const { container } = drawDesk();
    const days = container.querySelectorAll(".v2-cal-grid .v2-cal-plane[data-plan-date]");
    expect(days).toHaveLength(1);
    expect((days[0] as HTMLElement).dataset.planDate).toBe(sampleDay().input.date);
  });

  test("Pottery class onto 14:00: the verb while held, then the glaze task planned once, and said", () => {
    const { container } = drawDesk();
    const card = container.querySelector<HTMLElement>(`[data-mind-card="${POTTERY}"]`) as HTMLElement;
    const { plane, yOf } = today(container);
    expect(plannedTitles(container).filter((title) => title === GLAZE_TITLE)).toHaveLength(0);

    down(card, 10, 10);
    move(1250, yOf(14 * 60 + 5), plane);
    const ghost = container.querySelector(".v2-cal-drop") as HTMLElement;
    expect(ghost).not.toBeNull();
    expect(ghost.textContent).toBe(PLAN_FOR_COPY.verb("14:00", 50));
    expect(ghost.hasAttribute("data-refused")).toBe(false);
    up();

    expect(container.querySelector(".v2-cal-drop")).toBeNull();
    expect(plannedTitles(container).filter((title) => title === GLAZE_TITLE)).toHaveLength(1);
    const status = container.querySelector("[role='status']") as HTMLElement;
    expect(status.textContent).toContain(PLAN_FOR_COPY.done(GLAZE_TITLE, "14:00", 50));
  });

  test("a card with no task to plan is refused, says why, and plans nothing", () => {
    const { container } = drawDesk();
    // Garden has no linked group.
    const card = container.querySelector<HTMLElement>('[data-mind-card="concern:Areas/Garden.md"]') as HTMLElement;
    expect(card).not.toBeNull();
    const { plane, yOf } = today(container);
    const before = plannedTitles(container);
    down(card, 10, 10);
    move(1250, yOf(15 * 60), plane);
    const ghost = container.querySelector(".v2-cal-drop") as HTMLElement;
    expect(ghost.hasAttribute("data-refused")).toBe(true);
    expect(ghost.textContent).toBe(PLAN_FOR_COPY.noTask);
    up();
    expect(plannedTitles(container)).toEqual(before);
    expect((container.querySelector("[role='status']") as HTMLElement).textContent).toContain(PLAN_FOR_COPY.noTask);
  });

  test("off the sample it is refused until a later stage", () => {
    const { container } = drawDesk({ ...sampleMind(), initial: null, sample: false });
    const card = container.querySelector<HTMLElement>(`[data-mind-card="${POTTERY}"]`) as HTMLElement;
    expect(card).not.toBeNull();
    const { plane, yOf } = today(container);
    const before = plannedTitles(container);
    down(card, 10, 10);
    move(1250, yOf(14 * 60), plane);
    up();
    expect(plannedTitles(container)).toEqual(before);
    expect((container.querySelector("[role='status']") as HTMLElement).textContent).toContain(PLAN_FOR_COPY.notSample);
  });

  test("Not today and Finish task stay refused, with a reason", () => {
    for (const [pane, reason] of [
      ["not-today", PLAN_FOR_COPY.notToday],
      ["done", PLAN_FOR_COPY.finish],
    ] as const) {
      cleanup();
      const { container } = drawDesk();
      const card = container.querySelector<HTMLElement>(`[data-mind-card="${POTTERY}"]`) as HTMLElement;
      const frame = container.querySelector(`section.v2-frame[data-pane="${pane}"]`) as HTMLElement;
      expect(frame, pane).not.toBeNull();
      const before = plannedTitles(container);
      down(card, 10, 10);
      move(600, 600, frame);
      up();
      expect(plannedTitles(container), pane).toEqual(before);
      expect((container.querySelector("[role='status']") as HTMLElement).textContent, pane).toContain(reason);
    }
  });
});
