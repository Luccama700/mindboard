// The live desk in the browser: what a pane says when its part could not be
// read, a day read again while the page is open, and when it is read again.
//
// JSX would need a .tsx file, hence createElement, as in the other v2 tests.

import { createElement, type Attributes, type ComponentType, type ReactElement, type ReactNode } from "react";

import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const router = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

import { sampleDesk } from "@/app/lib/v2/fixtures/sample-desk";
import type { DeskScreenData, DeskTrouble } from "@/app/lib/v2/view/desk-data";
import { DESK_COPY } from "@/app/lib/v2/view/desk";
import { QUESTS_COPY } from "@/app/lib/v2/view/quests";
import type { TodayScreenData } from "@/app/lib/v2/view/screen-data";
import { DayProvider, useDay, type DayValue } from "@/app/v2/_components/day-provider";
import { DeskDataProvider } from "@/app/v2/_desk/desk-data-provider";
import { HeadsUp } from "@/app/v2/_desk/heads-up";
import { LiveRefresh, REFRESH_AFTER_MS, RETURN_AFTER_MS } from "@/app/v2/_desk/live-refresh";
import { PaneBox } from "@/app/v2/_desk/pane-box";
import { paneBody } from "@/app/v2/_desk/pane-registry";
import { HEADS_UP_COPY } from "@/app/v2/_desk/tutorial/copy";

function wrap<P extends { children: ReactNode }>(
  type: ComponentType<P>,
  props: Omit<P, "children"> & Attributes,
  ...children: ReactNode[]
): ReactElement {
  return createElement(type as ComponentType<Omit<P, "children">>, props, ...children);
}

function textOf(pane: string, data: DeskScreenData): string {
  const { container } = render(
    wrap(
      DeskDataProvider,
      { data },
      wrap(
        DayProvider,
        { data: data.today },
        wrap(PaneBox, { paneId: pane, style: { width: 464, height: 600 } }, createElement(paneBody(pane), { options: {} })),
      ),
    ),
  );
  const text = container.textContent ?? "";
  cleanup();
  return text;
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("a pane whose part could not be read", () => {
  const trouble: Required<DeskTrouble> = {
    tasks: "Tasks sentence.",
    calendar: "Calendar sentence.",
    done: "Done sentence.",
    money: "Money sentence.",
    forecast: "Forecast sentence.",
    mind: "Mind sentence.",
  };

  test("says so, and never that there is nothing", () => {
    const sample = sampleDesk(null);
    const input = { ...sample.today.input, candidates: [], fixed: [] };
    const unread: DeskScreenData = {
      ...sample,
      today: { ...sample.today, input, calendar: null },
      quests: null,
      money: null,
      trouble,
    };
    for (const pane of ["today", "past-due", "not-today", "lanes", "steps", "side-quests", "done"]) {
      expect(textOf(pane, unread), pane).toContain(trouble.tasks);
    }
    expect(textOf("past-due", unread)).not.toContain(DESK_COPY.nothingPastDue);
    expect(textOf("not-today", unread)).not.toContain(DESK_COPY.allFitToday);
    expect(textOf("calendar", unread)).toContain(trouble.calendar);
    for (const pane of ["forecast", "accounts", "coming-up", "ledger"]) {
      expect(textOf(pane, unread), pane).toContain(trouble.money);
    }
  });

  test("a forecast that failed costs the two panes it draws, and never says nothing is coming", () => {
    const sample = sampleDesk(null);
    const data: DeskScreenData = {
      ...sample,
      money: { ...sample.money!, forecast: [] },
      trouble: { forecast: trouble.forecast },
    };
    for (const pane of ["forecast", "coming-up"]) expect(textOf(pane, data), pane).toBe(trouble.forecast);
    for (const pane of ["accounts", "ledger"]) expect(textOf(pane, data), pane).not.toContain(trouble.forecast);
  });

  test("the line at the top speaks of notes only when there are some to read", () => {
    const sample = sampleDesk(null);
    const line = (vault: "not-connected" | "unread") => {
      const data: DeskScreenData = { ...sample, mind: { ...sample.mind!, vaultReadAt: null, vault } };
      const { container } = render(
        wrap(DeskDataProvider, { data }, wrap(DayProvider, { data: data.today }, createElement(HeadsUp, { where: "rail" }))),
      );
      const text = container.textContent ?? "";
      cleanup();
      return text;
    };
    expect(line("unread")).toContain(HEADS_UP_COPY.vaultNever);
    expect(line("not-connected")).not.toContain(HEADS_UP_COPY.vaultNever);
  });

  test("a history that failed costs the done pane only", () => {
    const sample = sampleDesk(null);
    const data: DeskScreenData = {
      ...sample,
      quests: { ...sample.quests!, done: [], historyThrough: null, historyDays: 0 },
      trouble: { done: trouble.done },
    };
    expect(textOf("done", data)).toContain(trouble.done);
    expect(textOf("done", data)).not.toContain(QUESTS_COPY.noHistory);
    expect(textOf("steps", data)).not.toContain(trouble.done);
  });
});

describe("the same day read again", () => {
  function follow(first: TodayScreenData) {
    let latest: DayValue | null = null;
    function Probe() {
      latest = useDay();
      return null;
    }
    const at = (data: TodayScreenData) => wrap(DayProvider, { data }, createElement(Probe));
    const view = render(at(first));
    return { day: () => latest!, read: (data: TodayScreenData) => view.rerender(at(data)) };
  }
  const later = (data: TodayScreenData, gone: string): TodayScreenData => ({
    ...data,
    input: {
      ...data.input,
      now: new Date(Date.parse(data.input.now) + 60_000).toISOString(),
      candidates: data.input.candidates.filter((candidate) => candidate.id !== gone),
    },
  });

  test("drops a task that is no longer open, and keeps what was pressed", () => {
    const { today } = sampleDesk(null);
    const page = follow(today);
    const planned = page.day().plan.blocks.filter((block) => block.taskId !== null && block.state === "planned");
    expect(planned.length).toBeGreaterThan(1);
    const [pressed, gone] = planned;
    act(() => page.day().onDone(pressed.id));

    page.read(later(today, gone.taskId!));
    const blocks = page.day().plan.blocks;
    expect(blocks.find((block) => block.id === pressed.id)?.state).toBe("done");
    expect(blocks.some((block) => block.taskId === gone.taskId)).toBe(false);
  });

  test("is not planned again when only the week beside it changed", () => {
    const { today } = sampleDesk(null);
    const page = follow(today);
    const before = page.day().plan;
    page.read({ ...today, input: { ...today.input }, calendar: null });
    expect(page.day().plan).toBe(before);
  });
});

describe("LiveRefresh", () => {
  const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<{ ok: boolean }>>();
  let visible: DocumentVisibilityState = "visible";

  beforeEach(() => {
    vi.useFakeTimers();
    router.refresh.mockClear();
    fetchMock.mockReset();
    fetchMock.mockResolvedValue({ ok: true });
    vi.stubGlobal("fetch", fetchMock);
    visible = "visible";
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => visible });
  });
  afterEach(() => {
    Reflect.deleteProperty(document, "visibilityState");
  });

  const show = (readAt = "2026-04-15T13:20:00.000Z") => render(createElement(LiveRefresh, { readAt }));
  const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

  test("reads an open desk again every few minutes", async () => {
    show();
    await pass(REFRESH_AFTER_MS - 1_000);
    expect(router.refresh).not.toHaveBeenCalled();
    await pass(60_000);
    expect(router.refresh).toHaveBeenCalledTimes(1);
    await pass(REFRESH_AFTER_MS + 60_000);
    expect(router.refresh).toHaveBeenCalledTimes(2);
  });

  test("reads it when it comes back to the front, unless that was a moment ago", async () => {
    show();
    await pass(10_000);
    await act(async () => void document.dispatchEvent(new Event("visibilitychange")));
    expect(router.refresh).not.toHaveBeenCalled();

    visible = "hidden";
    await pass(REFRESH_AFTER_MS * 10);
    expect(router.refresh).not.toHaveBeenCalled();
    visible = "visible";
    await act(async () => void document.dispatchEvent(new Event("visibilitychange")));
    await pass(0);
    expect(router.refresh).toHaveBeenCalledTimes(1);
    expect(RETURN_AFTER_MS).toBeLessThan(REFRESH_AFTER_MS);
  });

  test("leaves the desk as it is with no connection", async () => {
    fetchMock.mockRejectedValue(new TypeError("offline"));
    show();
    await pass(REFRESH_AFTER_MS * 3);
    expect(fetchMock).toHaveBeenCalled();
    expect(router.refresh).not.toHaveBeenCalled();
    fetchMock.mockResolvedValue({ ok: true });
    await act(async () => void window.dispatchEvent(new Event("online")));
    await pass(0);
    expect(router.refresh).toHaveBeenCalledTimes(1);
  });

  test("never under a finger", async () => {
    show();
    fireEvent.pointerDown(window);
    await pass(REFRESH_AFTER_MS * 2);
    expect(router.refresh).not.toHaveBeenCalled();
    fireEvent.pointerUp(window);
    await pass(60_000);
    expect(router.refresh).toHaveBeenCalledTimes(1);
  });

  test("a finger that left with the app does not hold it for good", async () => {
    show();
    fireEvent.pointerDown(window);
    visible = "hidden";
    await act(async () => void document.dispatchEvent(new Event("visibilitychange")));
    await pass(REFRESH_AFTER_MS);
    visible = "visible";
    await act(async () => void document.dispatchEvent(new Event("visibilitychange")));
    await pass(0);
    expect(router.refresh).toHaveBeenCalledTimes(1);
  });
});
