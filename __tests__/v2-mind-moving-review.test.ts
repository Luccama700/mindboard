// What the second look at "moving things" found, each written as the failing
// case first: a focus that outlived its card, names left in the bar when room
// view turned on, presses eaten after a cancelled move, a full board that said
// nothing, and a tab that could still save an old board over a newer one.
//
// EVERYTHING HERE IS INVENTED. No title describes anybody.

import { act, cleanup, fireEvent, render, within } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { MIND_CARD_CAP, parseMindSet, serializeMindSet, settle } from "@/app/lib/v2/mind/parse";
import { reconcile } from "@/app/lib/v2/mind/arrange";
import { MIND_KEY } from "@/app/lib/v2/mind/store";
import type { Card, MindScreenData, MindSet } from "@/app/lib/v2/mind/types";
import { MindProvider, useMind, useMindUndoStep, type MindContextValue } from "@/app/v2/_components/mind/context";
import { FIND_COPY, MIND_COPY } from "@/app/v2/_components/mind/copy";
import { MindBoardView, SHEET_GUARD_MS } from "@/app/v2/_components/mind/mind-pane";
import { LONG_PRESS_MS, SWIPE_PX } from "@/app/v2/_components/mind/use-card-drag";

import { smallBoard } from "./v2-mind-helpers";

const NOW = "2026-04-20T10:20:00Z";
const A = "concern:P/A.md";
const ADA = "Ada Placeholder";

class FakePointerEvent extends MouseEvent {
  pointerId: number;
  pointerType: string;
  constructor(type: string, init: PointerEventInit = {}) {
    super(type, init);
    this.pointerId = init.pointerId ?? 1;
    this.pointerType = init.pointerType ?? "mouse";
  }
}

const concern = (path: string, title: string, role: "projects" | "people" = "projects") => ({
  path, title, role, touchedAt: null, nextStep: null,
});
const DATA: MindScreenData = {
  vaultReadAt: "2026-04-20T09:12:00Z",
  concerns: [
    concern("P/A.md", "Thing A"),
    concern("P/B.md", "Thing B"),
    concern("P/E.md", "Thing E"),
    concern("People/D.md", ADA, "people"),
  ],
  groups: [
    { id: "g1", name: "Group one", color: "#888888", openCount: 0, nextTask: null, calendarId: null },
    { id: "g2", name: "Group two", color: "#888888", openCount: 0, nextTask: null, calendarId: null },
  ],
  ideas: [],
  initial: null,
};

let under: Element | null = null;
beforeEach(() => {
  (window as unknown as { PointerEvent: unknown }).PointerEvent = FakePointerEvent;
  (document as unknown as { elementFromPoint: unknown }).elementFromPoint = () => under;
  window.localStorage.clear();
  window.sessionStorage.clear();
  window.localStorage.setItem(MIND_KEY, serializeMindSet(smallBoard()));
  vi.useFakeTimers();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
  under = null;
});

function mount(data: MindScreenData = DATA) {
  const seen = { current: null as unknown as MindContextValue };
  const steps = { draws: 0 };
  function Probe() {
    seen.current = useMind();
    return null;
  }
  function StepProbe() {
    useMindUndoStep();
    steps.draws += 1;
    return null;
  }
  const { container } = render(
    createElement(
      MindProvider,
      null,
      createElement(Probe),
      createElement(StepProbe),
      createElement(MindBoardView, { data, now: NOW }),
    ),
  );
  return { container, seen, steps };
}
const q = (container: HTMLElement, selector: string) => container.querySelector(selector) as HTMLElement;
const cardOf = (container: HTMLElement, id: string) => q(container, `[data-mind-card="${id}"]`);
const regionOf = (container: HTMLElement, id: string) => q(container, `[data-mind-region="${id}"]`);
const stored = (): MindSet => JSON.parse(window.localStorage.getItem(MIND_KEY) ?? "null");
const dimmed = (container: HTMLElement) => container.querySelectorAll("[data-dimmed]").length;
const notice = (container: HTMLElement) => q(container, "[data-mind-notice]")?.textContent ?? null;

function pointer(
  type: "Down" | "Move" | "Up" | "Cancel",
  on: Element | Window,
  x: number,
  y: number,
  pointerType = "touch",
  buttons = 0,
) {
  act(() => {
    fireEvent[`pointer${type}`](on, { pointerId: 7, pointerType, clientX: x, clientY: y, button: 0, buttons });
  });
}
function swipeAway(card: Element) {
  pointer("Down", card, 300, 200);
  pointer("Move", window, 270, 202);
  pointer("Move", window, 300 - SWIPE_PX - 10, 204);
  pointer("Up", window, 300 - SWIPE_PX - 10, 204);
  act(() => vi.advanceTimersByTime(10));
}
const moreOf = (card: Element) => card.querySelector(".v2-mind-more") as HTMLElement;
function choose(container: HTMLElement, card: string, text: string) {
  fireEvent.click(moreOf(cardOf(container, card)));
  fireEvent.click(within(cardOf(container, card)).getByRole("menuitem", { name: text }));
}

describe("a focus never outlives its card", () => {
  test("a focused card swiped away takes the focus with it, and nothing stays faded", () => {
    const { container, seen } = mount();
    fireEvent.click(cardOf(container, A));
    expect(seen.current.focus?.path).toBe("P/A.md");
    expect(dimmed(container)).toBeGreaterThan(0);
    swipeAway(cardOf(container, A));
    expect(cardOf(container, A)).toBeNull();
    expect(seen.current.focus).toBeNull();
    expect(dimmed(container)).toBe(0);
  });

  test("the same when it is piled away, or its region closes", () => {
    const { container, seen } = mount();
    fireEvent.click(cardOf(container, A));
    fireEvent.keyDown(cardOf(container, A), { key: "p" });
    expect(cardOf(container, A)).toBeNull();
    expect(seen.current.focus).toBeNull();

    fireEvent.click(cardOf(container, "concern:P/B.md"));
    expect(seen.current.focus).not.toBeNull();
    fireEvent.click(within(regionOf(container, "making")).getByRole("button", { name: MIND_COPY.collapse }));
    expect(seen.current.focus).toBeNull();
  });

  test("a changed link moves what the focus lights", () => {
    const { container, seen } = mount();
    fireEvent.click(cardOf(container, A));
    expect(seen.current.focus?.groups).toEqual(["g2"]);
    choose(container, A, MIND_COPY.changeLink);
    act(() => vi.advanceTimersByTime(SHEET_GUARD_MS));
    fireEvent.click(within(q(container, "[role=dialog]")).getByRole("button", { name: "Group one" }));
    expect(seen.current.focus).toMatchObject({ path: "P/A.md", groups: ["g1"] });
  });
});

describe("room view, turned on after a change", () => {
  test("the bar's words about a private card are not shown in it", () => {
    const { container, seen } = mount();
    fireEvent.click(within(regionOf(container, "people")).getByRole("button", { name: MIND_COPY.open }));
    swipeAway(cardOf(container, "concern:People/D.md"));
    expect(notice(container)).toContain(ADA);
    act(() => seen.current.setRoom(true));
    expect(container.innerHTML).not.toContain(ADA);
  });

  test("nor by the Undo of an unmute", () => {
    const board = smallBoard();
    window.localStorage.setItem(
      MIND_KEY,
      serializeMindSet({ ...board, cards: board.cards.filter((c) => c.region !== "people"), muted: ["People/D.md"] }),
    );
    const { container, seen } = mount();
    fireEvent.click(within(q(container, "[data-mind-muted]")).getByRole("button", { name: MIND_COPY.unmute, hidden: true }));
    expect(q(container, "[data-mind-undo]").getAttribute("aria-label")).toContain(ADA);
    act(() => seen.current.setRoom(true));
    expect(container.innerHTML).not.toContain(ADA);
  });
});

describe("a move that was called off", () => {
  test("a swipe the browser took away does not eat the next press of the card's menu", () => {
    const { container } = mount();
    const card = cardOf(container, A);
    pointer("Down", card, 300, 200);
    pointer("Move", window, 260, 202);
    pointer("Cancel", window, 260, 202);
    fireEvent.click(moreOf(cardOf(container, A)));
    expect(within(cardOf(container, A)).getByRole("menu")).toBeTruthy();
  });

  test("nor does a mouse drag ended by Esc and let go somewhere else", () => {
    const { container } = mount();
    pointer("Down", cardOf(container, A), 100, 100, "mouse", 1);
    pointer("Move", window, 140, 140, "mouse", 1);
    act(() => void fireEvent.keyDown(document.body, { key: "Escape" }));
    pointer("Up", window, 400, 400, "mouse");
    act(() => vi.advanceTimersByTime(10));
    fireEvent.click(moreOf(cardOf(container, A)));
    expect(within(cardOf(container, A)).getByRole("menu")).toBeTruthy();
  });

  test("Esc in a drag ends the drag and keeps the focus", () => {
    const { container, seen } = mount();
    fireEvent.click(cardOf(container, A));
    pointer("Down", cardOf(container, "concern:P/B.md"), 100, 100, "mouse", 1);
    pointer("Move", window, 140, 140, "mouse", 1);
    expect(q(document.body, ".v2-mind-ghost")).not.toBeNull();
    act(() => void fireEvent.keyDown(cardOf(container, A), { key: "Escape" }));
    expect(q(document.body, ".v2-mind-ghost")).toBeNull();
    expect(seen.current.focus?.path).toBe("P/A.md");
  });

  test("a mouse whose button came up out of sight is not still dragging", () => {
    const { container } = mount();
    const before = window.localStorage.getItem(MIND_KEY);
    pointer("Down", cardOf(container, A), 100, 100, "mouse", 1);
    pointer("Move", window, 140, 140, "mouse", 1);
    pointer("Move", window, 200, 200, "mouse", 0);
    expect(q(document.body, ".v2-mind-ghost")).toBeNull();
    under = regionOf(container, "loose");
    pointer("Up", window, 200, 200, "mouse");
    expect(window.localStorage.getItem(MIND_KEY)).toBe(before);

    pointer("Down", q(container, '[data-mind-region="making"] > header'), 100, 100, "mouse", 1);
    pointer("Move", window, 140, 140, "mouse", 1);
    expect(q(document.body, ".v2-mind-ghost")).not.toBeNull();
    pointer("Move", window, 200, 200, "mouse", 0);
    expect(q(document.body, ".v2-mind-ghost")).toBeNull();
  });
});

describe("the click a browser sends after a mouse drop", () => {
  test("clears no focus and closes no menu, wherever it lands", () => {
    const { container, seen } = mount();
    fireEvent.click(cardOf(container, A));
    const grid = q(container, ".v2-mind-grid");

    pointer("Down", cardOf(container, "concern:P/B.md"), 100, 100, "mouse", 1);
    pointer("Move", window, 140, 140, "mouse", 1);
    pointer("Up", window, 140, 140, "mouse");
    fireEvent.click(grid);
    expect(seen.current.focus?.path).toBe("P/A.md");
    act(() => vi.advanceTimersByTime(10));

    pointer("Down", q(container, '[data-mind-region="making"] > header'), 100, 100, "mouse", 1);
    pointer("Move", window, 140, 140, "mouse", 1);
    pointer("Up", window, 140, 140, "mouse");
    fireEvent.click(grid);
    expect(seen.current.focus?.path).toBe("P/A.md");
    act(() => vi.advanceTimersByTime(10));

    // A click of its own still does.
    fireEvent.click(grid);
    expect(seen.current.focus).toBeNull();
  });
});

describe("a change that cannot be made", () => {
  test("a full board says so instead of doing nothing", () => {
    const many: Card[] = Array.from({ length: MIND_CARD_CAP }, (_, i) => ({
      id: `idea:n${i}`, ref: { kind: "idea", id: `n${i}`, text: `Thought ${i}`, path: null },
      region: "loose", index: i, size: 1, placedBy: "user",
    }));
    window.localStorage.setItem(MIND_KEY, serializeMindSet(settle({ ...smallBoard(), cards: many })));
    const { container, seen } = mount();
    const item = q(container, "[data-mind-tray-item]");
    fireEvent.click(within(item).getByRole("button", { name: MIND_COPY.placeIn }));
    act(() => vi.advanceTimersByTime(SHEET_GUARD_MS));
    fireEvent.click(within(q(container, "[role=dialog]")).getAllByRole("button")[0]);
    expect(stored().cards).toHaveLength(MIND_CARD_CAP);
    expect(notice(container)).toBe(MIND_COPY.full);
    expect(seen.current.said?.text).toBe(MIND_COPY.full);
  });

  test("a private region that still holds cards is not taken away: they would turn public", () => {
    const { container } = mount();
    const remove = () => {
      fireEvent.click(q(container, '[data-mind-region-menu="people"]'));
      fireEvent.click(within(regionOf(container, "people")).getByRole("menuitem", { name: MIND_COPY.removeRegion }));
    };
    remove();
    expect(regionOf(container, "people")).not.toBeNull();
    expect(notice(container)).toBe(MIND_COPY.privateKeeps);
  });

  test("a save the browser refuses is said for as long as it lasts", () => {
    const { container } = mount();
    expect(q(container, "[data-mind-unsaved-board]")).toBeNull();
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("full");
    });
    choose(container, A, MIND_COPY.mute);
    expect(cardOf(container, A)).toBeNull();
    expect(q(container, "[data-mind-unsaved-board]").textContent).toBe(MIND_COPY.unsaved);
  });
});

test("a tab that was locked never saves its old board over the one another tab started", () => {
  window.localStorage.setItem(MIND_KEY, JSON.stringify({ version: 9, strange: true }));
  const { container } = mount();
  // A change made while locked is kept in this page only.
  const first = q(container, "[data-mind-card]").dataset.mindCard as string;
  choose(container, first, MIND_COPY.mute);
  expect(JSON.parse(window.localStorage.getItem(MIND_KEY) as string).version).toBe(9);
  // Another tab starts over with its own board while a menu is open here, and this one hears nothing.
  const next = q(container, "[data-mind-card]").dataset.mindCard as string;
  fireEvent.click(moreOf(cardOf(container, next)));
  const theirs = settle({ ...smallBoard(), regions: smallBoard().regions.map((r) => (r.id === "making" ? { ...r, name: "theirs" } : r)) });
  window.localStorage.setItem(MIND_KEY, serializeMindSet(theirs));
  fireEvent.click(within(cardOf(container, next)).getByRole("menuitem", { name: MIND_COPY.mute }));
  expect(stored().regions.map((r) => r.name)).toContain("theirs");
  // And the next change is made on their board, not on the one this page kept.
  fireEvent.click(q(container, "[data-mind-region-menu]"));
  fireEvent.click(within(q(container, "[data-mind-region]")).getByRole("menuitem", { name: MIND_COPY.moveDown }));
  expect(stored().regions.map((r) => r.name)).toContain("theirs");
  expect(stored().cards.map((c) => c.id)).toContain("idea:i1");
});

test("things of a newer kind stay when the account has something new to offer", () => {
  const strange = { id: "song:1", ref: { kind: "song", id: "1" }, region: "loose", index: 9, size: 1, placedBy: "user" };
  const raw = JSON.parse(serializeMindSet(smallBoard()));
  raw.cards.push(strange);
  raw.tray.push({ kind: "song", id: "2" });
  const read = parseMindSet(raw) as MindSet;
  const next = reconcile(read, { ...DATA, concerns: [...DATA.concerns, concern("P/New.md", "New")] });
  expect(next).not.toBe(read);
  const saved = JSON.parse(serializeMindSet(next));
  expect(saved.cards).toContainEqual(strange);
  expect(saved.tray).toContainEqual({ kind: "song", id: "2" });
});

describe("the keyboard stays on the board", () => {
  test("after z, and after a choice that changes nothing", () => {
    const { container, seen } = mount();
    const card = cardOf(container, A);
    card.focus();
    fireEvent.keyDown(card, { key: "m" });
    act(() => vi.advanceTimersByTime(SHEET_GUARD_MS));
    fireEvent.click(within(q(container, "[role=dialog]")).getByRole("button", { name: "File in loose" }));
    expect(document.activeElement).toBe(cardOf(container, A));
    fireEvent.keyDown(document.activeElement as Element, { key: "z" });
    expect(container.contains(document.activeElement)).toBe(true);

    // Filed last in loose, and then again: the second time nothing changes.
    for (let i = 0; i < 2; i += 1) {
      const last = cardOf(container, "group:g1");
      last.focus();
      fireEvent.keyDown(last, { key: "m" });
      act(() => vi.advanceTimersByTime(SHEET_GUARD_MS));
      fireEvent.click(within(q(container, "[role=dialog]")).getByRole("button", { name: "File in loose" }));
    }
    expect(document.activeElement).toBe(cardOf(container, "group:g1"));
    expect(seen.current.said?.text).toBe(MIND_COPY.putBack);
  });
});

test("room view's hidden notes do not use up the answers of a search", () => {
  const people = Array.from({ length: 9 }, (_, i) => concern(`People/Cee ${i}.md`, `C ${i}`, "people"));
  const data = { ...DATA, concerns: [...DATA.concerns, ...people, concern("P/moved/C zebra.md", "C zebra")] };
  const { container, seen } = mount(data);
  act(() => seen.current.setRoom(true));
  choose(container, "concern:P/C.md", FIND_COPY.open);
  const dialog = q(container, "[role=dialog]");
  expect(dialog.textContent).toContain("C zebra");
  expect(dialog.textContent).not.toContain("People/");
});

test("a width says so, by name, in the bar's Undo", () => {
  const { container, seen } = mount();
  fireEvent.click(q(container, '[data-mind-region-menu="making"]'));
  fireEvent.click(within(regionOf(container, "making")).getByRole("menuitem", { name: MIND_COPY.wider }));
  expect(q(container, "[data-mind-undo]").getAttribute("aria-label")).toBe("Undo: resized making");
  expect(seen.current.said?.text).toBe("making is now full width.");
});

test("what a frame reads for its menu is not drawn again when the Mind speaks", () => {
  const { container, seen, steps } = mount();
  const before = steps.draws;
  act(() => seen.current.say?.("Something."));
  fireEvent.click(cardOf(container, A));
  expect(seen.current.focus).not.toBeNull();
  expect(steps.draws).toBe(before);
});

test("a held card is still a long press, so a swipe's guard never blocks one", () => {
  const { container } = mount();
  pointer("Down", cardOf(container, A), 300, 200);
  act(() => vi.advanceTimersByTime(LONG_PRESS_MS));
  expect(q(document.body, ".v2-mind-ghost")).not.toBeNull();
  pointer("Up", window, 300, 200);
  expect(q(document.body, ".v2-mind-ghost")).toBeNull();
});
