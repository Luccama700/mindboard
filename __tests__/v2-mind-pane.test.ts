// Lane E: the Mind pane. Drag (mouse and touch, synthetic Pointer Events),
// pile, the menu sheet, the keyboard, Undo, storage across a remount, room
// view, focus, and what mind.css promises.
//
// WHAT IS NOT PINNED HERE. jsdom lays nothing out and has no PointerEvent and
// no elementFromPoint, so the pointer is a small MouseEvent subclass, what is
// under it is stubbed, and card boxes are stubbed per element. Real touch
// dragging in a browser waits for a Playwright devDependency (Lucca's call).
//
// EVERYTHING HERE IS INVENTED. No title describes anybody.
//
// JSX would need a .tsx file, hence createElement, as in the other v2 tests.

import { readFileSync } from "node:fs";
import path from "node:path";

import postcss from "postcss";
import { act, cleanup, fireEvent, render, within } from "@testing-library/react";
import { createElement, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import type { MindScreenData, MindSet } from "@/app/lib/v2/mind/types";
import { MindProvider, ROOM_STORAGE_KEY, useMind, type MindContextValue } from "@/app/v2/_components/mind/context";
import * as copy from "@/app/v2/_components/mind/copy";
import { MIND_COPY } from "@/app/v2/_components/mind/copy";
import { MindBoardView, SHEET_GUARD_MS } from "@/app/v2/_components/mind/mind-pane";
import { EMPTY_COPY } from "@/app/v2/_desk/tutorial/copy";
import { LONG_PRESS_MS, PILE_HOLD_MS } from "@/app/v2/_components/mind/use-card-drag";
import {
  MIND_EVENT,
  MIND_STORAGE_KEY,
  MIND_UNREADABLE_KEY,
  type MindEventDetail,
} from "@/app/v2/_components/mind/use-mind-board";

const ROOT = path.resolve(__dirname, "..");
const NOW = "2026-04-20T10:20:00Z";

// ------------------------------------------------------------- the fixture

const DATA: MindScreenData = {
  vaultReadAt: "2026-04-20T09:12:00Z",
  concerns: [
    {
      path: "Projects/Short film.md",
      title: "Short film",
      role: "projects",
      touchedAt: "2026-04-18T08:00:00Z",
      nextStep: null,
    },
    { path: "Projects/Zine.md", title: "Zine", role: "projects", touchedAt: null, nextStep: null },
    {
      path: "People/Ada Placeholder.md",
      title: "Ada Placeholder",
      role: "people",
      touchedAt: null,
      nextStep: { text: "Return the borrowed lens", on: null },
    },
    { path: "Areas/Garden.md", title: "Garden", role: "areas", touchedAt: null, nextStep: null },
  ],
  groups: [
    { id: "g1", name: "Short film", color: "#7C9BFF", openCount: 3, nextTask: "Cut scene two", calendarId: null },
  ],
  ideas: [],
  initial: null,
};

/** A board with three regions, one private, and a waiting idea. */
function board(): MindSet {
  return {
    version: 1,
    regions: [
      { id: "making", name: "making", col: 1, row: 1, cols: 8, private: false, collapsed: false },
      { id: "later", name: "later", col: 9, row: 1, cols: 4, private: false, collapsed: false },
      { id: "people", name: "People", role: "people", col: 1, row: 2, cols: 12, private: true, collapsed: false },
    ],
    cards: [
      { id: "a", ref: { kind: "concern", path: "Projects/Short film.md" }, region: "later", index: 0, size: 1, placedBy: "auto" },
      { id: "b", ref: { kind: "concern", path: "Projects/Zine.md" }, region: "making", index: 0, size: 1, placedBy: "auto" },
      { id: "c", ref: { kind: "concern", path: "Areas/Garden.md" }, region: "making", index: 1, size: 1, placedBy: "auto" },
      { id: "p", ref: { kind: "concern", path: "People/Ada Placeholder.md" }, region: "people", index: 0, size: 1, placedBy: "auto" },
    ],
    tray: [{ kind: "idea", id: "i1", text: "A zine about bus stops", path: null }],
    links: {},
    muted: [],
  };
}

const data = (initial: MindSet | null = board()): MindScreenData => ({ ...DATA, initial });

// ------------------------------------------------------------ the pointer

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

beforeEach(() => {
  (window as unknown as { PointerEvent: unknown }).PointerEvent = FakePointerEvent;
  (document as unknown as { elementFromPoint: unknown }).elementFromPoint = () => under;
  window.localStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  under = null;
});

/** Give an element a box, so the drag can tell its edges from its middle. */
function box(element: Element, rect = { left: 0, top: 0, width: 200, height: 80 }) {
  element.getBoundingClientRect = () =>
    ({ ...rect, right: rect.left + rect.width, bottom: rect.top + rect.height, x: rect.left, y: rect.top, toJSON() {} }) as DOMRect;
}

function down(element: Element, pointerType: "mouse" | "touch", x = 0, y = 0) {
  act(() => {
    fireEvent.pointerDown(element, { pointerId: 7, pointerType, clientX: x, clientY: y, button: 0 });
  });
}
function move(x: number, y: number, over: Element | null, pointerType = "mouse") {
  under = over;
  act(() => {
    fireEvent.pointerMove(window, { pointerId: 7, pointerType, clientX: x, clientY: y });
  });
}
function up(pointerType = "mouse") {
  act(() => {
    fireEvent.pointerUp(window, { pointerId: 7, pointerType });
  });
}

// ------------------------------------------------------------- rendering

function mount(d: MindScreenData = data(), wrap = true) {
  const seen = { current: null as unknown as MindContextValue };
  function Probe() {
    seen.current = useMind();
    return null;
  }
  const tree = (): ReactNode =>
    wrap
      ? createElement(MindProvider, null, createElement(Probe), createElement(MindBoardView, { data: d, now: NOW }))
      : createElement(MindBoardView, { data: d, now: NOW });
  const result = render(tree());
  return { ...result, seen };
}

const card = (container: HTMLElement, id: string) =>
  container.querySelector(`[data-mind-card="${id}"]`) as HTMLElement;
const region = (container: HTMLElement, id: string) =>
  container.querySelector(`[data-mind-region="${id}"]`) as HTMLElement;
/** Card ids in a region, in the order drawn. */
const idsIn = (container: HTMLElement, id: string) =>
  [...region(container, id).querySelectorAll(":scope > ol > [data-mind-card]")].map(
    (el) => (el as HTMLElement).dataset.mindCard,
  );
const stored = (): MindSet => JSON.parse(window.localStorage.getItem(MIND_STORAGE_KEY) ?? "null");

// ===========================================================================

describe("the board draws", () => {
  test("regions in reading order, cards in their order, the tray", () => {
    const { container } = mount();
    const names = [...container.querySelectorAll(".v2-mind-region-name")].map((el) => el.textContent);
    // The engine always keeps a "loose" region (parse.ts settle), so a board given without one gains it.
    expect(names).toEqual(["making", "later", "People", "loose", MIND_COPY.tray]);
    expect(idsIn(container, "making")).toEqual(["b", "c"]);
    expect(container.querySelector("[data-mind-tray-item]")?.textContent).toContain("A zine about bus stops");
  });

  test("a linked group shows as a dot and a tint, never a border, and says it was linked by name", () => {
    const { container } = mount();
    const film = card(container, "a");
    expect(film.querySelector(".v2-mind-dot")).not.toBeNull();
    expect(film.style.getPropertyValue("--v2-mind-dot")).toBe("#7C9BFF");
    expect(film.style.borderLeft).toBe("");
    expect(film.textContent).toContain("Cut scene two");
    expect(film.textContent).toContain("linked by name");
    expect(film.textContent).toContain("touched 2d ago");
    expect(card(container, "b").textContent).toContain("No tasks linked");
  });

  test("a concern the vault no longer has is drawn missing, with its last name", () => {
    const set = board();
    set.cards.push({ id: "x", ref: { kind: "concern", path: "Projects/Gone.md" }, region: "later", index: 1, size: 1, placedBy: "user" });
    const { container } = mount(data(set));
    expect(card(container, "x").dataset.state).toBe("missing");
    expect(card(container, "x").textContent).toContain("Gone");
    expect(card(container, "x").textContent).toContain("Not at this path. Moved?");
  });

  test("an unread vault is said, not guessed", () => {
    const { container } = mount({ ...data(), vaultReadAt: null });
    expect(card(container, "b").dataset.state).toBe("unread");
    expect(card(container, "b").textContent).toContain(MIND_COPY.unreadNever);
  });

  test("private regions open closed, whatever was saved, and open on a press", () => {
    const { container } = mount();
    const people = region(container, "people");
    expect(people.querySelector("[data-mind-card]")).toBeNull();
    fireEvent.click(within(people).getByRole("button", { name: MIND_COPY.open }));
    expect(card(container, "p")).not.toBeNull();
  });

  test("with no board saved and none given, the first board is laid out from the concerns", () => {
    const { container } = mount(data(null));
    const names = [...container.querySelectorAll(".v2-mind-region-name")].map((el) => el.textContent);
    // Lane D's first board: a region per role (named as the vault's folders), then loose.
    expect(names).toEqual(["projects", "topics", "areas", "people", "loose", MIND_COPY.tray]);
    expect(region(container, "people").dataset.private).toBe("");
  });
});

// ===========================================================================

describe("dragging with a mouse", () => {
  test("picks up after 4 px, shows the insertion line, and drops between cards", () => {
    const { container, seen } = mount();
    const film = card(container, "a");
    const garden = card(container, "c");
    box(garden);
    down(film, "mouse", 0, 0);
    move(3, 0, garden);
    expect(film.dataset.lifted).toBeUndefined();
    move(10, 0, garden); // the left edge of Garden: before it
    expect(card(container, "a").dataset.lifted).toBe("");
    expect(region(container, "making").querySelector(".v2-mind-insert")).not.toBeNull();
    up();
    expect(idsIn(container, "making")).toEqual(["b", "a", "c"]);
    expect(seen.current.said?.text).toBe("Moved Short film to making, 2 of 3.");
    expect(stored().cards.find((c) => c.id === "a")).toMatchObject({ region: "making", index: 1, placedBy: "user" });
  });

  test("over a region, says what letting go will do, and files at its end", () => {
    const { container } = mount();
    const making = region(container, "making");
    down(card(container, "a"), "mouse");
    move(20, 20, making.querySelector(".v2-mind-region-head"));
    expect(making.textContent).toContain(copy.fileLabel("making"));
    up();
    expect(idsIn(container, "making")).toEqual(["b", "c", "a"]);
  });

  test("over an empty region, its note stays where it was and the line is drawn inside it", () => {
    // The line used to replace the note, so the region shrank under the
    // pointer and a drop near its bottom edge landed nowhere.
    const set = board();
    set.cards = set.cards.map((c) => (c.id === "a" ? { ...c, region: "making", index: 2 } : c));
    const { container } = mount(data(set));
    const later = region(container, "later");
    const note = later.querySelector(".v2-mind-empty");
    expect(note?.textContent).toBe(EMPTY_COPY.region);
    down(card(container, "b"), "mouse");
    move(20, 20, note);
    const during = region(container, "later").querySelector(".v2-mind-empty");
    expect(during?.textContent).toBe(EMPTY_COPY.region);
    expect(during?.querySelector(".v2-mind-insert")).not.toBeNull();
    expect(region(container, "later").querySelector("ol")).toBeNull();
    up();
    expect(idsIn(container, "later")).toEqual(["b"]);
  });

  test("the line between cards sits on a card's edge and adds no item to the list", () => {
    const { container } = mount();
    const garden = card(container, "c");
    box(garden);
    down(card(container, "a"), "mouse", 0, 0);
    move(10, 0, garden);
    const making = region(container, "making");
    const items = [...making.querySelectorAll(":scope > ol > *")];
    expect(items.every((el) => el.hasAttribute("data-mind-card"))).toBe(true);
    expect(card(container, "c").querySelector(":scope > .v2-mind-insert")?.getAttribute("data-at")).toBe("before");
    up();
  });

  test("held over the middle of a card for 300 ms, piles", () => {
    vi.useFakeTimers();
    const { container, seen } = mount();
    const zine = card(container, "b");
    box(zine);
    down(card(container, "a"), "mouse");
    move(100, 40, zine);
    expect(zine.dataset.pileTarget).toBeUndefined();
    act(() => vi.advanceTimersByTime(PILE_HOLD_MS));
    expect(card(container, "b").dataset.pileTarget).toBe("");
    expect(card(container, "b").textContent).toContain(copy.pileLabel("Zine"));
    up();
    expect(stored().cards.find((c) => c.id === "a")?.pile).toBe("b");
    expect(card(container, "b").textContent).toContain(copy.pileCount(1));
    expect(seen.current.said?.text).toBe("Piled Short film with Zine.");
  });

  test("Esc cancels a live drag, and nothing moves", () => {
    const { container } = mount();
    down(card(container, "a"), "mouse");
    move(30, 0, region(container, "making"));
    act(() => {
      fireEvent.keyDown(window, { key: "Escape" });
    });
    up();
    expect(idsIn(container, "later")).toEqual(["a"]);
    expect(window.localStorage.getItem(MIND_STORAGE_KEY)).toBeNull();
  });

  test("an idea dragged from the tray onto a region is placed there", () => {
    const { container } = mount();
    const idea = container.querySelector("[data-mind-tray-item]") as HTMLElement;
    down(idea, "mouse");
    move(30, 0, region(container, "later"));
    up();
    expect(container.querySelector("[data-mind-tray-item]")).toBeNull();
    expect(stored().cards.some((c) => c.ref.kind === "idea" && c.region === "later")).toBe(true);
  });
});

describe("dragging with a finger", () => {
  test("8 px of travel before 450 ms is a scroll, and nothing is lifted", () => {
    vi.useFakeTimers();
    const { container } = mount();
    const film = card(container, "a");
    down(film, "touch");
    move(0, 12, region(container, "making"), "touch");
    act(() => vi.advanceTimersByTime(LONG_PRESS_MS));
    move(0, 40, region(container, "making"), "touch");
    up("touch");
    expect(card(container, "a").dataset.lifted).toBeUndefined();
    expect(idsIn(container, "later")).toEqual(["a"]);
  });

  test("a 450 ms press lifts it, and it drops where the finger lets go", () => {
    vi.useFakeTimers();
    const { container } = mount();
    down(card(container, "a"), "touch");
    act(() => vi.advanceTimersByTime(LONG_PRESS_MS - 1));
    expect(card(container, "a").dataset.lifted).toBeUndefined();
    act(() => vi.advanceTimersByTime(1));
    expect(card(container, "a").dataset.lifted).toBe("");
    move(0, 60, region(container, "making"), "touch");
    up("touch");
    expect(idsIn(container, "making")).toEqual(["b", "c", "a"]);
  });

  test("once lifted, the finger's moves hold the page still and the long press opens no menu", () => {
    // In a real browser the first move after the lift started a pan, the pan
    // cancelled the pointer, and the card fell back where it was.
    vi.useFakeTimers();
    const { container } = mount();
    const touchMove = () => {
      const event = new Event("touchmove", { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    };
    const menu = () => {
      const event = new MouseEvent("contextmenu", { cancelable: true, bubbles: true });
      card(container, "a").dispatchEvent(event);
      return event.defaultPrevented;
    };
    expect(touchMove()).toBe(false);
    down(card(container, "a"), "touch");
    expect(touchMove()).toBe(false); // before the lift, a move may still scroll
    expect(menu()).toBe(true);
    act(() => vi.advanceTimersByTime(LONG_PRESS_MS));
    expect(touchMove()).toBe(true);
    move(0, 60, region(container, "making"), "touch");
    up("touch");
    expect(touchMove()).toBe(false);
    expect(idsIn(container, "making")).toEqual(["b", "c", "a"]);
  });

  test("touch piles too", () => {
    vi.useFakeTimers();
    const { container } = mount();
    const zine = card(container, "b");
    box(zine);
    down(card(container, "a"), "touch");
    act(() => vi.advanceTimersByTime(LONG_PRESS_MS));
    move(100, 40, zine, "touch");
    act(() => vi.advanceTimersByTime(PILE_HOLD_MS));
    up("touch");
    expect(stored().cards.find((c) => c.id === "a")?.pile).toBe("b");
  });
});

// ===========================================================================

describe("Undo", () => {
  test("is always on screen, names the step, and takes it back", () => {
    const { container, seen } = mount();
    const undo = container.querySelector("[data-mind-undo]") as HTMLElement;
    expect(undo.getAttribute("aria-label")).toBe(MIND_COPY.nothingToUndo);
    down(card(container, "a"), "mouse");
    move(30, 0, region(container, "making"));
    up();
    expect(undo.getAttribute("aria-label")).toBe("Undo: moved Short film");
    fireEvent.click(undo);
    expect(idsIn(container, "later")).toEqual(["a"]);
    expect(stored().cards.find((c) => c.id === "a")?.region).toBe("later");
    expect(seen.current.said?.text).toBe("Undid: moved Short film.");
  });

  test("z on the board undoes, and the ring holds 20 steps", () => {
    const { container } = mount();
    const before = idsIn(container, "making");
    for (let i = 0; i < 21; i += 1) {
      const target = i % 2 === 0 ? "making" : "later";
      down(card(container, "a"), "mouse");
      move(30, 0, region(container, target));
      up();
    }
    const pane = container.querySelector("[data-mind-pane]") as HTMLElement;
    for (let i = 0; i < 25; i += 1) fireEvent.keyDown(pane, { key: "z" });
    // 21 moves, only 20 undone: back to where the first move left it (a at making's end),
    // not to the start, where a was in later.
    expect(idsIn(container, "making")).toEqual([...before, "a"]);
  });
});

describe("storage", () => {
  test("a remount from storage keeps the board", () => {
    const first = mount();
    down(card(first.container, "a"), "mouse");
    move(30, 0, region(first.container, "making"));
    up();
    first.unmount();
    const { container } = mount();
    expect(idsIn(container, "making")).toEqual(["b", "c", "a"]);
  });

  test("a board saved by a newer build is kept unread and untouched", () => {
    const newer = JSON.stringify({ version: 2, regions: "not ours to read" });
    window.localStorage.setItem(MIND_STORAGE_KEY, newer);
    const { container } = mount();
    expect(container.textContent).toContain(MIND_COPY.locked);
    down(card(container, "a"), "mouse");
    move(30, 0, region(container, "making"));
    up();
    // The change shows for this page, and the saved text is exactly as it was.
    expect(idsIn(container, "making")).toEqual(["b", "c", "a"]);
    expect(window.localStorage.getItem(MIND_STORAGE_KEY)).toBe(newer);
  });

  test("through lane D's engine: a newer board survives a mount, a change and a remount untouched", () => {
    const newer = JSON.stringify({ version: 7, regions: [], cards: [], tray: [], links: {}, muted: [], future: true });
    window.localStorage.setItem(MIND_STORAGE_KEY, newer);
    const first = mount();
    expect(first.container.textContent).toContain(MIND_COPY.locked);
    fireEvent.keyDown(card(first.container, "b"), { key: "p" });
    expect(window.localStorage.getItem(MIND_STORAGE_KEY)).toBe(newer);
    first.unmount();
    const { container } = mount();
    expect(container.textContent).toContain(MIND_COPY.locked);
    expect(window.localStorage.getItem(MIND_STORAGE_KEY)).toBe(newer);
  });

  test("each change hands the page the engine's own event", () => {
    const events: MindEventDetail[] = [];
    const listen = (event: Event) => events.push((event as CustomEvent<MindEventDetail>).detail);
    window.addEventListener(MIND_EVENT, listen);
    try {
      const { container } = mount();
      fireEvent.keyDown(card(container, "b"), { key: "p" });
      expect(events).toHaveLength(1);
      expect(events[0].event).toMatchObject({ kind: "pile", card: "b", onto: "c" });
    } finally {
      window.removeEventListener(MIND_EVENT, listen);
    }
  });
});

// ===========================================================================

describe("the menu path and the sheet", () => {
  test("Move to... files a card, and ignores taps for 450 ms after it opens", () => {
    vi.useFakeTimers();
    const { container } = mount();
    fireEvent.click(within(card(container, "a")).getByRole("button", { name: /Card menu/ }));
    fireEvent.click(within(card(container, "a")).getByRole("menuitem", { name: MIND_COPY.moveTo }));
    const sheet = container.querySelector("[role='dialog']") as HTMLElement;
    const option = within(sheet).getByRole("button", { name: copy.fileLabel("making") });
    fireEvent.click(option); // the ghost click
    expect(idsIn(container, "later")).toEqual(["a"]);
    act(() => vi.advanceTimersByTime(SHEET_GUARD_MS));
    fireEvent.click(option);
    expect(idsIn(container, "making")).toEqual(["b", "c", "a"]);
    expect(container.querySelector("[role='dialog']")).toBeNull();
  });

  test("Pile with... piles, and Take out of the pile undoes the pile", () => {
    vi.useFakeTimers();
    const { container } = mount();
    fireEvent.click(within(card(container, "a")).getByRole("button", { name: /Card menu/ }));
    fireEvent.click(within(card(container, "a")).getByRole("menuitem", { name: MIND_COPY.pileWith }));
    act(() => vi.advanceTimersByTime(SHEET_GUARD_MS));
    fireEvent.click(within(container.querySelector("[role='dialog']") as HTMLElement).getByRole("button", { name: copy.pileLabel("Zine") }));
    expect(stored().cards.find((c) => c.id === "a")?.pile).toBe("b");
    fireEvent.click(within(card(container, "b")).getByRole("button", { name: MIND_COPY.unpile }));
    expect(stored().cards.find((c) => c.id === "a")?.pile).toBeUndefined();
  });

  test("Mute takes the card off and Undo brings it back", () => {
    const { container } = mount();
    fireEvent.click(within(card(container, "c")).getByRole("button", { name: /Card menu/ }));
    fireEvent.click(within(card(container, "c")).getByRole("menuitem", { name: MIND_COPY.mute }));
    expect(card(container, "c")).toBeNull();
    // The engine keeps muted concerns by path (store.ts muteConcern).
    expect(stored().muted).toContain("Areas/Garden.md");
    fireEvent.click(container.querySelector("[data-mind-undo]") as HTMLElement);
    expect(card(container, "c")).not.toBeNull();
  });

  test("New region is named inline", () => {
    const { container } = mount();
    fireEvent.click(within(container).getByRole("button", { name: MIND_COPY.newRegion }));
    const input = within(container).getByRole("textbox", { name: MIND_COPY.regionName });
    fireEvent.change(input, { target: { value: "reading" } });
    fireEvent.submit(input.closest("form") as HTMLFormElement);
    const names = [...container.querySelectorAll(".v2-mind-region-name")].map((el) => el.textContent);
    expect(names).toContain("reading");
  });

  test("Put it down adds an idea to the tray", () => {
    const { container } = mount();
    const input = within(container).getByRole("textbox", { name: MIND_COPY.putDown });
    fireEvent.change(input, { target: { value: "Call the print shop" } });
    fireEvent.submit(input.closest("form") as HTMLFormElement);
    expect(container.querySelector(".v2-mind-tray")?.textContent).toContain("Call the print shop");
  });
});

describe("the keyboard", () => {
  test("Space picks up, arrows move, Space drops", () => {
    const { container, seen } = mount();
    const film = card(container, "a");
    film.focus();
    fireEvent.keyDown(film, { key: " " });
    expect(seen.current.said?.text).toBe(MIND_COPY.picked);
    expect(card(container, "a").dataset.held).toBe("");
    // later is after making in reading order: back one step lands at making's end.
    fireEvent.keyDown(card(container, "a"), { key: "ArrowLeft" });
    expect(region(container, "making").querySelector(".v2-mind-insert")).not.toBeNull();
    fireEvent.keyDown(card(container, "a"), { key: "ArrowUp" });
    fireEvent.keyDown(card(container, "a"), { key: " " });
    expect(idsIn(container, "making")).toEqual(["b", "a", "c"]);
    expect(seen.current.said?.text).toBe("Moved Short film to making, 2 of 3.");
  });

  test("Esc cancels a pick-up", () => {
    const { container, seen } = mount();
    const film = card(container, "a");
    fireEvent.keyDown(film, { key: " " });
    fireEvent.keyDown(card(container, "a"), { key: "ArrowLeft" });
    fireEvent.keyDown(card(container, "a"), { key: "Escape" });
    expect(idsIn(container, "later")).toEqual(["a"]);
    expect(seen.current.said?.text).toBe(MIND_COPY.cancelled);
  });

  test("p piles onto the next card, and m opens Move to...", () => {
    const { container } = mount();
    fireEvent.keyDown(card(container, "b"), { key: "p" });
    expect(stored().cards.find((c) => c.id === "b")?.pile).toBe("c");
    fireEvent.keyDown(card(container, "a"), { key: "m" });
    expect(container.querySelector("[role='dialog']")?.getAttribute("aria-label")).toBe(MIND_COPY.moveTo);
  });
});

describe("every path tells the same event", () => {
  test("drag, menu and keyboard each end in one mb-v2-mind event", () => {
    vi.useFakeTimers();
    const events: MindEventDetail[] = [];
    const listen = (event: Event) => events.push((event as CustomEvent<MindEventDetail>).detail);
    window.addEventListener(MIND_EVENT, listen);
    try {
      const { container } = mount();
      down(card(container, "a"), "mouse");
      move(30, 0, region(container, "making"));
      up();
      fireEvent.keyDown(card(container, "b"), { key: "p" });
      fireEvent.click(container.querySelector("[data-mind-undo]") as HTMLElement);
      fireEvent.click(within(card(container, "c")).getByRole("button", { name: /Card menu/ }));
      fireEvent.click(within(card(container, "c")).getByRole("menuitem", { name: MIND_COPY.moveTo }));
      act(() => vi.advanceTimersByTime(SHEET_GUARD_MS));
      fireEvent.click(within(container.querySelector("[role='dialog']") as HTMLElement).getByRole("button", { name: copy.fileLabel("later") }));
      // Each event also carries the engine's own event (store.ts MindEvent); the path is what is pinned here.
      expect(events.map(({ op, via }) => ({ op, via }))).toEqual([
        { op: "move", via: "drag" },
        { op: "pile", via: "keyboard" },
        { op: "undo", via: "button" },
        { op: "move", via: "menu" },
      ]);
    } finally {
      window.removeEventListener(MIND_EVENT, listen);
    }
  });
});

// ===========================================================================

describe("focus", () => {
  test("a tap on a concern focuses it with its linked groups, the rest dim, Esc clears", () => {
    const { container, seen } = mount();
    fireEvent.click(card(container, "a"));
    // The calendars and the tasks it lights and dims ride along; g1 carries none here.
    expect(seen.current.focus).toEqual({
      path: "Projects/Short film.md",
      groups: ["g1"],
      calendars: { lit: [], dim: [] },
      tasks: { lit: [], dim: [] },
    });
    expect(card(container, "a").dataset.focused).toBe("");
    expect(card(container, "b").dataset.dimmed).toBe("");
    fireEvent.keyDown(container.querySelector("[data-mind-pane]") as HTMLElement, { key: "Escape" });
    expect(seen.current.focus).toBeNull();
  });

  test("a tap on empty space clears it", () => {
    const { container, seen } = mount();
    fireEvent.click(card(container, "b"));
    expect(seen.current.focus?.path).toBe("Projects/Zine.md");
    fireEvent.click(container.querySelector(".v2-mind-grid") as HTMLElement);
    expect(seen.current.focus).toBeNull();
  });
});

describe("room view", () => {
  test("no private title reaches the DOM, even in a region that was opened", () => {
    const { container, seen } = mount();
    fireEvent.click(within(region(container, "people")).getByRole("button", { name: MIND_COPY.open }));
    expect(container.textContent).toContain("Ada Placeholder");
    act(() => seen.current.setRoom(true));
    expect(container.querySelector("[data-mind-pane]")?.hasAttribute("data-room")).toBe(true);
    expect(container.innerHTML).not.toContain("Ada Placeholder");
    expect(container.innerHTML).not.toContain("Return the borrowed lens");
    expect(region(container, "people").textContent).toContain(MIND_COPY.privateHidden);
  });

  test("leaves money cards out", () => {
    const set = board();
    set.cards.push({ id: "m", ref: { kind: "money", id: "acct-1" }, region: "later", index: 1, size: 1, placedBy: "user" });
    const { container, seen } = mount(data(set));
    expect(card(container, "m")).not.toBeNull();
    act(() => seen.current.setRoom(true));
    expect(card(container, "m")).toBeNull();
  });

  test("the bar's Room view switch turns it on and off, and is drawn only under a provider", () => {
    const { container, seen, unmount } = mount();
    const button = within(container.querySelector(".v2-mind-bar") as HTMLElement).getByRole("button", {
      name: MIND_COPY.room,
    });
    expect(button.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(button);
    expect(seen.current.room).toBe(true);
    expect(container.innerHTML).not.toContain("Ada Placeholder");
    expect(button.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(button);
    expect(seen.current.room).toBe(false);
    unmount();
    window.localStorage.clear();
    const alone = mount(data(), false);
    expect(alone.container.querySelector("[data-mind-room]")).toBeNull();
  });

  test("is kept per device under mb-v2-room", () => {
    const first = mount();
    act(() => first.seen.current.setRoom(true));
    expect(window.localStorage.getItem(ROOM_STORAGE_KEY)).toBe("1");
    first.unmount();
    const { seen } = mount();
    expect(seen.current.room).toBe(true);
  });
});

// ===========================================================================

describe("mind.css", () => {
  const css = readFileSync(path.join(ROOT, "app/v2/mind.css"), "utf8");
  const sheet = postcss.parse(css);

  test("never moves a transform in a transition", () => {
    sheet.walkDecls(/^transition/, (decl) => {
      expect(decl.value, decl.toString()).not.toMatch(/transform|all/);
    });
  });

  test("has a reduced motion block that leaves only a fade", () => {
    let found = false;
    sheet.walkAtRules("media", (rule) => {
      if (!rule.params.includes("prefers-reduced-motion")) return;
      found = true;
      rule.walkDecls(/^transition/, (decl) => expect(decl.value).toMatch(/^opacity/));
    });
    expect(found).toBe(true);
  });

  test("draws the insertion line and the verb out of the flow, so a drag never moves its own target", () => {
    for (const selector of ["[data-v2-root] .v2-mind-insert", "[data-v2-root] .v2-mind-verb"]) {
      let position: string | null = null;
      sheet.walkRules((rule) => {
        if (rule.selector !== selector) return;
        rule.walkDecls("position", (decl) => {
          position = decl.value;
        });
      });
      expect(position, selector).toBe("absolute");
    }
  });

  test("draws no thick border on one side of anything", () => {
    sheet.walkDecls(/^border-(left|right|inline-start|inline-end|top|bottom)(-width)?$/, (decl) => {
      const px = /([0-9.]+)px/.exec(decl.value);
      expect(px === null || Number(px[1]) <= 1, decl.toString()).toBe(true);
    });
  });

  test("puts regions on a 12 column grid only from 900 px of pane", () => {
    const rules: string[] = [];
    sheet.walkAtRules("container", (rule) => {
      rule.walkDecls("grid-template-columns", (decl) => {
        rules.push(`${rule.params} ${decl.value}`);
      });
    });
    expect(rules).toEqual(["v2-pane (width >= 900px) repeat(12, minmax(0, 1fr))"]);
  });

  test("keeps finger targets at 44 px on a coarse pointer", () => {
    let found = false;
    sheet.walkAtRules("media", (rule) => {
      if (rule.params !== "(pointer: coarse)") return;
      rule.walkDecls("min-height", (decl) => {
        found = true;
        expect(decl.value).toBe("44px");
      });
    });
    expect(found).toBe(true);
  });

  test("keeps small text at 12 px or more", () => {
    sheet.walkDecls(/^--v2-mind-small$/, (decl) => {
      expect(Number.parseFloat(decl.value)).toBeGreaterThanOrEqual(12);
    });
  });
});

describe("the copy", () => {
  const EM_DASH = String.fromCharCode(0x2014);
  const EN_DASH = String.fromCharCode(0x2013);
  test("has no em dash and no en dash, in the strings or the sentences", () => {
    const texts: string[] = [
      ...Object.values(MIND_COPY),
      copy.fileLabel("x"),
      copy.pileLabel("x"),
      copy.undoLabel("x"),
      copy.movedSentence("x", "y", 1, 2),
      copy.piledSentence("x", "y"),
      copy.undidSentence("x"),
      copy.pileCount(2),
      copy.cardCount(2),
    ];
    for (const text of texts) {
      expect(text.includes(EM_DASH), text).toBe(false);
      expect(text.includes(EN_DASH), text).toBe(false);
    }
  });
});

// ===========================================================================
// Review fixes, 23 Dec. Each test below failed on the lane as it was.

/** Open a card's menu and choose one item in it. Each press focuses first, as a browser's does. */
function menuChoose(container: HTMLElement, id: string, item: string) {
  const more = within(card(container, id)).getByRole("button", { name: /Card menu/ });
  more.focus();
  fireEvent.click(more);
  const choice = within(card(container, id)).getByRole("menuitem", { name: item });
  choice.focus();
  fireEvent.click(choice);
}
const sheetOf = (container: HTMLElement) => container.querySelector("[role='dialog']") as HTMLElement;
const undoButton = (container: HTMLElement) => container.querySelector("[data-mind-undo]") as HTMLElement;

describe("room view never names a private card (review fixes)", () => {
  test("the Pile with... sheet offers no card from a private region", () => {
    vi.useFakeTimers();
    const { container, seen } = mount();
    act(() => seen.current.setRoom(true));
    menuChoose(container, "a", MIND_COPY.pileWith);
    const sheet = sheetOf(container);
    expect(within(sheet).getByRole("button", { name: copy.pileLabel("Zine") })).toBeTruthy();
    expect(sheet.textContent).not.toContain("Ada Placeholder");
    expect(container.innerHTML).not.toContain("Ada Placeholder");
  });

  test("the tray names no People concern in room view, and says something waits", () => {
    const extra: MindScreenData = {
      ...data(),
      concerns: [
        ...DATA.concerns,
        { path: "People/Bo Placeholder.md", title: "Bo Placeholder", role: "people", touchedAt: null, nextStep: null },
        { path: "Topics/Kites.md", title: "Kites", role: "topics", touchedAt: null, nextStep: null },
      ],
    };
    const { container, seen } = mount(extra);
    const tray = () => container.querySelector(".v2-mind-tray") as HTMLElement;
    expect(tray().textContent).toContain("Bo Placeholder");
    act(() => seen.current.setRoom(true));
    expect(container.innerHTML).not.toContain("Bo Placeholder");
    expect(tray().textContent).toContain("Kites");
    expect(tray().textContent).toContain(MIND_COPY.trayHidden);
  });

  test("Undo never names a private card in room view, on the button or aloud", () => {
    const { container, seen } = mount();
    fireEvent.click(within(region(container, "people")).getByRole("button", { name: MIND_COPY.open }));
    menuChoose(container, "p", MIND_COPY.mute);
    expect(undoButton(container).getAttribute("title")).toContain("Ada Placeholder");
    act(() => seen.current.setRoom(true));
    expect(container.innerHTML).not.toContain("Ada Placeholder");
    expect(undoButton(container).getAttribute("aria-label")).toBe(copy.undoLabel(copy.UNDO_PRIVATE));
    fireEvent.click(undoButton(container));
    expect(seen.current.said?.text).not.toContain("Ada Placeholder");
    expect(container.innerHTML).not.toContain("Ada Placeholder");
  });

  test("a change made in room view is said without the private name", () => {
    vi.useFakeTimers();
    const set = board();
    // A public card moved into the private region by its Move to... sheet
    // (the arrows never enter a closed or private region).
    const { container, seen } = mount(data(set));
    act(() => seen.current.setRoom(true));
    fireEvent.click(within(card(container, "a")).getByRole("button", { name: /Card menu/ }));
    fireEvent.click(within(card(container, "a")).getByRole("menuitem", { name: MIND_COPY.moveTo }));
    act(() => vi.advanceTimersByTime(SHEET_GUARD_MS));
    fireEvent.click(
      within(container.querySelector("[role='dialog']") as HTMLElement).getByRole("button", {
        name: copy.fileLabel("People"),
      }),
    );
    // Short film went into People, which room view hides: it is not named.
    expect(stored().cards.find((c) => c.id === "a")?.region).toBe("people");
    expect(seen.current.said?.text).not.toContain("Short film");
    expect(container.innerHTML).not.toContain("Short film");
  });

  test("turning room view on drops the last sentence, which may name a private card", () => {
    const { container, seen } = mount();
    fireEvent.click(within(region(container, "people")).getByRole("button", { name: MIND_COPY.open }));
    menuChoose(container, "p", MIND_COPY.mute);
    expect(seen.current.said?.text).toContain("Ada Placeholder");
    act(() => seen.current.setRoom(true));
    expect(seen.current.said ?? null).toBeNull();
  });

  test("p never piles onto a card room view hides", () => {
    const { container, seen } = mount();
    act(() => seen.current.setRoom(true));
    // Short film is the last public card; the next one in reading order is private.
    fireEvent.keyDown(card(container, "a"), { key: "p" });
    expect(stored()?.cards.find((c) => c.id === "a")?.pile).toBeUndefined();
    expect(seen.current.said?.text ?? "").not.toContain("Ada Placeholder");
  });
});

describe("the region grid (review fixes)", () => {
  const css = readFileSync(path.join(ROOT, "app/v2/mind.css"), "utf8");
  const sheet = postcss.parse(css);

  test("mind.css places each region at its column and row, and packs nothing into gaps", () => {
    const decls: Record<string, string> = {};
    sheet.walkAtRules("container", (rule) => {
      rule.walkRules("[data-v2-root] .v2-mind-region", (r) => r.walkDecls((d) => {
        decls[d.prop] = d.value;
      }));
    });
    expect(decls["grid-column"]).toMatch(/var\(--v2-mind-col[^)]*\)\s*\/\s*span var\(--v2-mind-span/);
    expect(decls["grid-row"]).toMatch(/var\(--v2-mind-row/);
    sheet.walkDecls("grid-auto-flow", (d) => expect(d.value).not.toMatch(/dense/));
  });

  test("each region is handed its place, in reading order, never overlapping", () => {
    const set = board();
    // Wider than the space beside it: drawn on its own row, after making.
    set.regions[1] = { ...set.regions[1], col: 7, cols: 6 };
    const { container } = mount(data(set));
    const vars = (id: string) => {
      const style = region(container, id).style;
      return ["--v2-mind-col", "--v2-mind-row", "--v2-mind-span"].map((v) => style.getPropertyValue(v));
    };
    expect(vars("making")).toEqual(["1", "1", "8"]);
    expect(vars("later")).toEqual(["7", "2", "6"]);
    expect(vars("people")).toEqual(["1", "3", "12"]);
  });
});

describe("on lane D's ids (the engine's first board)", () => {
  // The engine names a card by its thing ("concern:Projects/Short film.md",
  // with a slash and a space) and a region by its name, not "a" or "r5".
  const FILM = "concern:Projects/Short film.md";

  test("a card with the engine's id moves through the sheet and keeps the keyboard", () => {
    vi.useFakeTimers();
    const { container } = mount(data(null));
    expect(card(container, FILM)).not.toBeNull();
    card(container, FILM).focus();
    fireEvent.keyDown(card(container, FILM), { key: "m" });
    act(() => vi.advanceTimersByTime(SHEET_GUARD_MS));
    fireEvent.click(within(sheetOf(container)).getByRole("button", { name: copy.fileLabel("areas") }));
    expect(idsIn(container, "areas")).toContain(FILM);
    expect(document.activeElement).toBe(card(container, FILM));
    expect(stored().cards.find((c) => c.id === FILM)?.placedBy).toBe("user");
  });

  test("a new region gets the engine's id from its name, and the keyboard lands on it", () => {
    const { container } = mount(data(null));
    fireEvent.click(within(container).getByRole("button", { name: MIND_COPY.newRegion }));
    const input = within(container).getByRole("textbox", { name: MIND_COPY.regionName });
    input.focus();
    fireEvent.change(input, { target: { value: "Reading list" } });
    fireEvent.submit(input.closest("form") as HTMLFormElement);
    const made = region(container, "reading-list");
    expect(made).not.toBeNull();
    expect(made.contains(document.activeElement)).toBe(true);
  });
});

describe("the keyboard stays on the board after a change (review fixes)", () => {
  test("a Space drop into another region keeps the keyboard on the card", () => {
    const { container } = mount();
    const film = card(container, "a");
    film.focus();
    fireEvent.keyDown(film, { key: " " });
    fireEvent.keyDown(card(container, "a"), { key: "ArrowLeft" });
    fireEvent.keyDown(card(container, "a"), { key: " " });
    expect(idsIn(container, "making")).toEqual(["b", "c", "a"]);
    expect(document.activeElement).toBe(card(container, "a"));
  });

  test("a choice in the Move to... sheet, opened with m, lands on the card", () => {
    vi.useFakeTimers();
    const { container } = mount();
    card(container, "a").focus();
    fireEvent.keyDown(card(container, "a"), { key: "m" });
    expect(sheetOf(container).contains(document.activeElement)).toBe(true);
    act(() => vi.advanceTimersByTime(SHEET_GUARD_MS));
    fireEvent.click(within(sheetOf(container)).getByRole("button", { name: copy.fileLabel("making") }));
    expect(document.activeElement).toBe(card(container, "a"));
  });

  test("Close, or Esc, gives the keyboard back to the card the sheet was opened for", () => {
    vi.useFakeTimers();
    const { container } = mount();
    card(container, "b").focus();
    fireEvent.keyDown(card(container, "b"), { key: "m" });
    act(() => vi.advanceTimersByTime(SHEET_GUARD_MS));
    fireEvent.click(within(sheetOf(container)).getByRole("button", { name: MIND_COPY.close }));
    expect(sheetOf(container)).toBeNull();
    expect(document.activeElement).toBe(card(container, "b"));
    fireEvent.keyDown(card(container, "b"), { key: "m" });
    fireEvent.keyDown(sheetOf(container), { key: "Escape" });
    expect(sheetOf(container)).toBeNull();
    expect(document.activeElement).toBe(card(container, "b"));
  });

  test("Pile with... lands on the top of the pile", () => {
    vi.useFakeTimers();
    const { container } = mount();
    menuChoose(container, "a", MIND_COPY.pileWith);
    act(() => vi.advanceTimersByTime(SHEET_GUARD_MS));
    const option = within(sheetOf(container)).getByRole("button", { name: copy.pileLabel("Zine") });
    option.focus();
    fireEvent.click(option);
    expect(document.activeElement).toBe(card(container, "b"));
  });

  test("placing from the tray lands on the card it made", () => {
    vi.useFakeTimers();
    const { container } = mount();
    const item = container.querySelector("[data-mind-tray-item]") as HTMLElement;
    fireEvent.click(within(item).getByRole("button", { name: MIND_COPY.placeIn }));
    act(() => vi.advanceTimersByTime(SHEET_GUARD_MS));
    const option = within(sheetOf(container)).getByRole("button", { name: copy.fileLabel("later") });
    option.focus();
    fireEvent.click(option);
    const placed = stored().cards.find((c) => c.ref.kind === "idea")!;
    expect(document.activeElement).toBe(card(container, placed.id));
  });

  test("Close region keeps the keyboard on its own button, which is still on screen", () => {
    const { container } = mount();
    const toggle = within(region(container, "making")).getByRole("button", { name: MIND_COPY.collapse });
    toggle.focus();
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(toggle);
  });

  test("a choice in the region menu lands on the region's menu button", () => {
    const { container } = mount();
    const more = within(region(container, "later")).getByRole("button", { name: /Region menu/ });
    more.focus();
    fireEvent.click(more);
    const up = within(region(container, "later")).getByRole("menuitem", { name: MIND_COPY.moveUp });
    up.focus();
    fireEvent.click(up);
    expect(document.activeElement?.getAttribute("data-mind-region-menu")).toBe("later");
  });

  test("a mute lands on Undo, and a later redraw never pulls the keyboard back", () => {
    const { container } = mount();
    menuChoose(container, "c", MIND_COPY.mute);
    expect(document.activeElement).toBe(undoButton(container));
    const input = within(container).getByRole("textbox", { name: MIND_COPY.putDown });
    input.focus();
    fireEvent.change(input, { target: { value: "Water the ferns" } });
    fireEvent.submit(input.closest("form") as HTMLFormElement);
    expect(document.activeElement).toBe(input);
  });
});

describe("a pick-up left by Tab (review fixes)", () => {
  test("is put back, the line goes, and z undoes again", () => {
    const { container, seen } = mount();
    fireEvent.keyDown(card(container, "b"), { key: "p" });
    expect(stored().cards.find((c) => c.id === "b")?.pile).toBe("c");
    const film = card(container, "a");
    film.focus();
    fireEvent.keyDown(film, { key: " " });
    fireEvent.keyDown(card(container, "a"), { key: "ArrowLeft" });
    expect(container.querySelector(".v2-mind-insert")).not.toBeNull();
    act(() => card(container, "c").focus());
    expect(card(container, "a").dataset.held).toBeUndefined();
    expect(container.querySelector(".v2-mind-insert")).toBeNull();
    expect(seen.current.said?.text).toBe(MIND_COPY.cancelled);
    fireEvent.keyDown(card(container, "c"), { key: "z" });
    expect(stored().cards.find((c) => c.id === "b")?.pile).toBeUndefined();
  });

  test("a drop is never said as cancelled", () => {
    const { container, seen } = mount();
    const film = card(container, "a");
    film.focus();
    fireEvent.keyDown(film, { key: " " });
    fireEvent.keyDown(card(container, "a"), { key: "ArrowLeft" });
    fireEvent.keyDown(card(container, "a"), { key: " " });
    expect(seen.current.said?.text).toBe("Moved Short film to making, 3 of 3.");
  });
});

describe("an idea typed on the board (review fixes)", () => {
  test("is never lost to Mute: the menu sends it back to the tray, and a remount keeps it", () => {
    const set = board();
    set.cards.push({ id: "i", ref: set.tray[0], region: "later", index: 1, size: 1, placedBy: "user" });
    set.tray = [];
    const first = mount(data(set));
    menuChoose(first.container, "i", MIND_COPY.toTray);
    expect(card(first.container, "i")).toBeNull();
    first.unmount();
    const { container } = mount(data(set));
    expect(container.querySelector(".v2-mind-tray")?.textContent).toContain("A zine about bus stops");
  });
});

describe("a saved text that is no board (review fixes)", () => {
  test("does not lock the board, says so plainly, saves again, and keeps a copy of the old text", () => {
    const whole = JSON.stringify(board());
    const cut = whole.slice(0, whole.length - 20);
    window.localStorage.setItem(MIND_STORAGE_KEY, cut);
    const { container } = mount();
    expect(container.textContent).not.toContain(MIND_COPY.locked);
    expect(container.textContent).toContain(MIND_COPY.unreadable);
    down(card(container, "a"), "mouse");
    move(30, 0, region(container, "making"));
    up();
    expect(stored().cards.find((c) => c.id === "a")?.region).toBe("making");
    expect(window.localStorage.getItem(MIND_UNREADABLE_KEY)).toBe(cut);
  });
});
