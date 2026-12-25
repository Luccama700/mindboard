// Moving things on the Mind: a region by its header and its corner, a card
// swiped away, a drop beside the regions, a card whose note moved, and Undo in
// the pane menu. The pointer is synthetic and boxes are stubbed (jsdom lays
// nothing out), so what a browser does with them is driven separately.
//
// EVERYTHING HERE IS INVENTED. No title describes anybody.

import { act, cleanup, fireEvent, render, within } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { sampleMind } from "@/app/lib/v2/fixtures/sample-mind";
import { compareRegions, serializeMindSet, settle } from "@/app/lib/v2/mind/parse";
import { findNotes, repointCard } from "@/app/lib/v2/mind/repoint";
import { MIND_KEY, orderRegion, pileCard, placeRegion } from "@/app/lib/v2/mind/store";
import type { MindScreenData, MindSet, Region } from "@/app/lib/v2/mind/types";
import { MindProvider, useMind, type MindContextValue } from "@/app/v2/_components/mind/context";
import { FIND_COPY, MIND_COPY, foundSentence, undoLabel } from "@/app/v2/_components/mind/copy";
import { EDGE_PX, edgeScroll, edgeSpeed } from "@/app/v2/_components/mind/edge-scroll";
import { MindBoardView, SHEET_GUARD_MS } from "@/app/v2/_components/mind/mind-pane";
import { LONG_PRESS_MS, SWIPE_PX } from "@/app/v2/_components/mind/use-card-drag";
import { regionMoveAt, regionSizeAt, type GridShape } from "@/app/v2/_components/mind/use-region-drag";
import { PaneMenu } from "@/app/v2/_desk/pane-menu";
import { EMPTY_TILE_SET } from "@/app/lib/v2/tiles";

import { deepFreeze, seeded, smallBoard } from "./v2-mind-helpers";

const NOW = "2026-04-20T10:20:00Z";
const order = (set: MindSet) => [...set.regions].sort(compareRegions).map((region) => region.id);
const place = (set: MindSet, id: string) => set.regions.find((region) => region.id === id) as Region;

function noOverlap(set: MindSet) {
  set.regions.forEach((a, i) =>
    set.regions.slice(i + 1).forEach((b) => {
      expect(a.row === b.row && a.col < b.col + b.cols && b.col < a.col + a.cols, `${a.id}/${b.id}`).toBe(false);
    }),
  );
}

// ------------------------------------------------------------------ the ops

describe("placeRegion and orderRegion", () => {
  test("a region lands on its cell, what is there gives way down, and no cards move", () => {
    const set = deepFreeze(smallBoard());
    const change = placeRegion(set, "loose", 1, 1);
    expect(place(change.set, "loose")).toMatchObject({ col: 1, row: 1 });
    expect(order(change.set)[0]).toBe("loose");
    noOverlap(change.set);
    expect(change.set.cards).toEqual(set.cards);
    expect(change.event).toEqual({ kind: "region-move", region: "loose" });
  });

  test("dragged anywhere, again and again, the board never overlaps, grows hollow or loses anything", () => {
    const random = seeded(11);
    let set = settle(sampleMind().initial as MindSet);
    const ids = order(set);
    const cards = set.cards.length;
    for (let i = 0; i < 400; i += 1) {
      const id = ids[Math.floor(random() * ids.length)];
      set =
        random() < 0.5
          ? placeRegion(set, id, 1 + Math.floor(random() * 12), 1 + Math.floor(random() * 6)).set
          : orderRegion(set, id, Math.floor(random() * ids.length)).set;
      noOverlap(set);
      expect(settle(set)).toBe(set);
      expect(set.regions).toHaveLength(ids.length);
      expect(set.cards).toHaveLength(cards);
      expect(Math.max(...set.regions.map((region) => region.row))).toBeLessThanOrEqual(ids.length + 6);
    }
  });

  test("a place in the order is exactly that place, and the others keep theirs", () => {
    const set = deepFreeze(settle(sampleMind().initial as MindSet));
    const ids = order(set);
    for (const id of ids) {
      for (let to = 0; to < ids.length; to += 1) {
        const want = ids.filter((other) => other !== id);
        want.splice(to, 0, id);
        expect(order(orderRegion(set, id, to).set), `${id} to ${to}`).toEqual(want);
      }
    }
    expect(orderRegion(set, ids[1], 1).event).toBeNull();
    expect(orderRegion(set, "nowhere", 0).refused).toBe("unknown-region");
  });
});

describe("where a held region would land", () => {
  const region = (id: string, col: number, row: number, cols: Region["cols"]): Region => ({
    id, name: id, private: false, collapsed: false, col, row, cols,
  });
  // 1188 px wide: a column and its gap are 100 px.
  const wide: GridShape = {
    stacked: false,
    width: 1188,
    boxes: [
      { region: region("a", 1, 1, 8), left: 0, top: 0, width: 788, height: 300 },
      { region: region("b", 9, 1, 4), left: 800, top: 0, width: 388, height: 200 },
      { region: region("c", 1, 2, 12), left: 0, top: 312, width: 1188, height: 100 },
    ],
  };

  test("on the grid: the nearest column, the row under the pointer, a new row past the end", () => {
    expect(regionMoveAt(wide, "b", 810, 350, 10)?.target).toEqual({ kind: "cell", col: 9, row: 2 });
    expect(regionMoveAt(wide, "b", 260, 350, 10)?.target).toEqual({ kind: "cell", col: 4, row: 2 });
    expect(regionMoveAt(wide, "b", 10, 600, 10)?.target).toEqual({ kind: "cell", col: 1, row: 3 });
    // Off the right edge it stays on the grid.
    expect(regionMoveAt(wide, "a", 5000, 10, 0)?.target).toEqual({ kind: "cell", col: 5, row: 1 });
    // Where it is already, and past the end when it is alone on the last row: nothing.
    expect(regionMoveAt(wide, "b", 815, 20, 10)?.target).toBeNull();
    expect(regionMoveAt(wide, "c", 10, 900, 10)?.target).toBeNull();
  });

  test("stacked: before the region whose upper half it is over", () => {
    const stacked: GridShape = {
      stacked: true,
      width: 366,
      boxes: wide.boxes.map((box, at) => ({ ...box, left: 0, top: at * 212, width: 366, height: 200 })),
    };
    expect(regionMoveAt(stacked, "c", 20, 10, 0)?.target).toEqual({ kind: "order", index: 0 });
    expect(regionMoveAt(stacked, "a", 20, 300, 0)?.target).toBeNull();
    expect(regionMoveAt(stacked, "a", 20, 330, 0)?.target).toEqual({ kind: "order", index: 1 });
    expect(regionMoveAt(stacked, "a", 20, 2000, 0)?.target).toEqual({ kind: "order", index: 2 });
    expect(regionSizeAt(stacked, "a", 100)).toBeNull();
  });

  test("the corner takes the nearest width that fits from its column", () => {
    expect(regionSizeAt(wide, "a", 600)?.target).toEqual({ kind: "cols", cols: 6 });
    expect(regionSizeAt(wide, "a", 1188)?.target).toEqual({ kind: "cols", cols: 12 });
    expect(regionSizeAt(wide, "a", -50)?.target).toEqual({ kind: "cols", cols: 3 });
    expect(regionSizeAt(wide, "a", 780)?.target).toBeNull();
    expect(regionSizeAt(wide, "b", 3000)?.target).toBeNull();
  });
});

describe("a note that moved", () => {
  const concern = (path: string, title: string) => ({ path, title, role: "projects" as const, touchedAt: null, nextStep: null });
  const data: MindScreenData = {
    vaultReadAt: NOW,
    concerns: [concern("Projects/Film/Short film.md", "Short film"), concern("Projects/Film notes.md", "Film notes"), concern("P/B.md", "Thing B")],
    groups: [],
    ideas: [],
    initial: null,
  };
  const board = (): MindSet => {
    const set = smallBoard();
    return settle({
      ...set,
      cards: set.cards.map((card) =>
        card.id === "concern:P/A.md"
          ? { ...card, id: "concern:Projects/Short film.md", ref: { kind: "concern", path: "Projects/Short film.md" } }
          : card,
      ),
      links: { "Projects/Short film.md": "g2" },
      tray: [{ kind: "concern", path: "Projects/Film/Short film.md" }],
    });
  };

  test("is found by its name, the same name first, and never one with a card already", () => {
    expect(findNotes(board(), data, "Short film")[0].path).toBe("Projects/Film/Short film.md");
    expect(findNotes(board(), data, "film").map((c) => c.path)).toEqual(["Projects/Film notes.md", "Projects/Film/Short film.md"]);
    expect(findNotes(board(), data, "Thing B")).toEqual([]);
    expect(findNotes(board(), data, "  ")).toEqual([]);
  });

  test("keeps its place, its pile and its link, and leaves the tray", () => {
    const piled = pileCard(board(), "concern:P/B.md", "concern:Projects/Short film.md").set;
    const change = repointCard(deepFreeze(piled), "concern:Projects/Short film.md", "Projects/Film/Short film.md");
    const id = "concern:Projects/Film/Short film.md";
    expect(change.event).toEqual({ kind: "repoint", card: id, region: "making" });
    expect(change.set.cards.find((card) => card.id === id)).toMatchObject({ region: "making", index: 0 });
    expect(change.set.cards.find((card) => card.id === "concern:P/B.md")?.pile).toBe(id);
    expect(change.set.links).toEqual({ "Projects/Film/Short film.md": "g2" });
    expect(change.set.tray).toEqual([]);
    expect(repointCard(change.set, id, "P/B.md").refused).toBe("same");
    expect(repointCard(change.set, "group:g1", "P/X.md").refused).toBe("unknown-card");
  });
});

// ------------------------------------------------------------- edge scroll

describe("scrolling at the edge", () => {
  test("starts below the bar that covers the top, is fastest past the edge, and stops at the end", () => {
    const el = { scrollTop: 100, scrollHeight: 1000, clientHeight: 400 } as Element;
    const box = { el, top: 100, bottom: 500 };
    expect(edgeSpeed(300, box)).toBe(0);
    expect(edgeSpeed(100 + EDGE_PX, box)).toBe(0);
    expect(edgeSpeed(140, box)).toBeLessThan(0);
    // On the bar, or further up on what is above the list: full speed, not more.
    expect(edgeSpeed(60, box)).toBe(-14);
    expect(edgeSpeed(-500, box)).toBe(-14);
    expect(edgeSpeed(900, box)).toBe(14);
    expect(edgeSpeed(100, { ...box, el: { ...el, scrollTop: 0 } as Element })).toBeCloseTo(0);
  });

  test("a finger that slid off the list keeps scrolling the list it came from, until it stops", () => {
    vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame", "performance"] });
    const list = document.createElement("div");
    const chrome = document.createElement("div");
    document.body.append(list, chrome);
    list.style.overflowY = "auto";
    Object.defineProperties(list, { scrollHeight: { value: 3000 }, clientHeight: { value: 600 } });
    list.getBoundingClientRect = () => ({ left: 0, right: 390, top: 100, bottom: 700, width: 390, height: 600 }) as DOMRect;
    list.scrollTop = 1000;
    (document as unknown as { elementFromPoint: unknown }).elementFromPoint = () => chrome;
    let told = 0;
    const scroll = edgeScroll(list, () => (told += 1));
    expect(scroll.at(200, 400)).toBe(false);
    expect(scroll.at(200, 30)).toBe(true);
    vi.advanceTimersByTime(500);
    expect(list.scrollTop).toBeLessThan(800);
    expect(told).toBeGreaterThan(10);
    scroll.stop();
    const there = list.scrollTop;
    vi.advanceTimersByTime(500);
    expect(list.scrollTop).toBe(there);
    list.remove();
    chrome.remove();
    vi.useRealTimers();
  });
});

// ---------------------------------------------------------------- the pane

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
const DATA: MindScreenData = {
  vaultReadAt: "2026-04-20T09:12:00Z",
  concerns: [
    { path: "P/A.md", title: "Thing A", role: "projects", touchedAt: null, nextStep: null },
    { path: "P/B.md", title: "Thing B", role: "projects", touchedAt: null, nextStep: null },
    { path: "P/moved/C.md", title: "C", role: "projects", touchedAt: null, nextStep: null },
    { path: "People/D.md", title: "Ada Placeholder", role: "people", touchedAt: null, nextStep: null },
  ],
  groups: [],
  ideas: [],
  initial: null,
};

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
  vi.useRealTimers();
  under = null;
});

function mount() {
  const seen = { current: null as unknown as MindContextValue };
  function Probe() {
    seen.current = useMind();
    return null;
  }
  const { container } = render(
    createElement(MindProvider, null, createElement(Probe), createElement(MindBoardView, { data: DATA, now: NOW })),
  );
  return { container, seen };
}
const q = (container: HTMLElement, selector: string) => container.querySelector(selector) as HTMLElement;
const cardOf = (container: HTMLElement, id: string) => q(container, `[data-mind-card="${id}"]`);
const stored = (): MindSet => JSON.parse(window.localStorage.getItem(MIND_KEY) ?? "null");
const undoOf = (container: HTMLElement) => q(container, "[data-mind-undo]");

function pointer(type: "Down" | "Move" | "Up" | "Cancel", on: Element | Window, x: number, y: number, pointerType = "touch") {
  act(() => {
    fireEvent[`pointer${type}`](on, { pointerId: 7, pointerType, clientX: x, clientY: y, button: 0 });
  });
}
function box(el: Element, left: number, top: number, width: number, height: number) {
  el.getBoundingClientRect = () =>
    ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON() {} }) as DOMRect;
}

describe("a swipe to the left", () => {
  const A = "concern:P/A.md";

  test("shows what it will do, mutes past the mark, and Undo beside the words brings the card back", () => {
    const { container, seen } = mount();
    pointer("Down", cardOf(container, A), 300, 200);
    pointer("Move", window, 270, 202);
    expect(cardOf(container, A).style.transform).toBe("translateX(-30px)");
    expect(q(container, ".v2-mind-swipe").textContent).toBe(MIND_COPY.mute);
    pointer("Move", window, 300 - SWIPE_PX, 230);
    expect(q(container, ".v2-mind-swipe").hasAttribute("data-ready")).toBe(true);
    pointer("Up", window, 300 - SWIPE_PX, 230);
    expect(stored().muted).toContain("P/A.md");
    expect(cardOf(container, A)).toBeNull();
    expect(seen.current.said?.text).toBe("Muted Thing A.");
    const notice = q(container, ".v2-mind-bar [data-mind-notice]");
    fireEvent.click(within(notice).getByRole("button", { name: MIND_COPY.undo }));
    expect(stored().muted).not.toContain("P/A.md");
    expect(cardOf(container, A)).not.toBeNull();
    expect(q(container, "[data-mind-notice]")).toBeNull();
  });

  test("let go too early, taken away by the browser, or up and down, it changes nothing", () => {
    const { container } = mount();
    const before = window.localStorage.getItem(MIND_KEY);
    pointer("Down", cardOf(container, A), 300, 200);
    pointer("Move", window, 300 - SWIPE_PX - 20, 200);
    pointer("Move", window, 260, 200);
    pointer("Up", window, 260, 200);
    pointer("Down", cardOf(container, A), 300, 200);
    pointer("Move", window, 100, 200);
    pointer("Cancel", window, 100, 200);
    pointer("Down", cardOf(container, A), 300, 200);
    pointer("Move", window, 285, 260);
    pointer("Move", window, 100, 260);
    pointer("Up", window, 100, 260);
    // To the right it is nothing, and a mouse drags instead.
    pointer("Down", cardOf(container, A), 100, 200);
    pointer("Move", window, 300, 200);
    pointer("Up", window, 300, 200);
    expect(window.localStorage.getItem(MIND_KEY)).toBe(before);
    expect(cardOf(container, A).style.transform).toBe("");
  });

  test("a held card (the long press) is never a swipe", () => {
    const { container } = mount();
    pointer("Down", cardOf(container, A), 300, 200);
    act(() => vi.advanceTimersByTime(LONG_PRESS_MS));
    pointer("Move", window, 100, 200);
    expect(q(container, ".v2-mind-swipe")).toBeNull();
    pointer("Up", window, 100, 200);
    expect(stored().muted).not.toContain("P/A.md");
  });
});

test("a finger let go on the bar over the first region files the card there", () => {
  const { container } = mount();
  const item = q(container, "[data-mind-tray-item]");
  for (const [id, top] of [["making", -40], ["people", 172], ["loose", 384]] as const) {
    box(q(container, `[data-mind-region="${id}"]`), 0, top, 366, 200);
  }
  pointer("Down", item, 180, 700);
  act(() => vi.advanceTimersByTime(LONG_PRESS_MS));
  under = q(container, ".v2-mind-bar");
  pointer("Move", window, 180, 30);
  expect(q(document.body, ".v2-mind-ghost-verb").textContent).toBe("File in making");
  pointer("Up", window, 180, 30);
  const key = item.dataset.mindTrayItem;
  expect(stored().cards.find((card) => card.id === key)?.region).toBe("making");
});

describe("a region held by its header", () => {
  function laidOut(container: HTMLElement, wide: boolean) {
    const grid = q(container, ".v2-mind-grid");
    if (wide) grid.style.display = "grid";
    box(grid, 0, 100, wide ? 1188 : 366, 700);
    const at = wide
      ? { making: [0, 100, 788, 300], people: [800, 100, 388, 200], loose: [0, 412, 1188, 200] }
      : { making: [0, 100, 366, 200], people: [0, 312, 366, 60], loose: [0, 384, 366, 200] };
    for (const [id, [left, top, width, height]] of Object.entries(at)) {
      box(q(container, `[data-mind-region="${id}"]`), left, top, width, height);
    }
  }
  const head = (container: HTMLElement, id: string) => q(container, `[data-mind-region="${id}"] > header`);

  test("goes to a row and a column with a mouse, says so, and Undo names it", () => {
    const { container, seen } = mount();
    laidOut(container, true);
    pointer("Down", head(container, "loose"), 20, 420, "mouse");
    pointer("Move", window, 20, 200, "mouse");
    expect(q(document.body, ".v2-mind-ghost-verb").textContent).toBe("Row 1");
    expect(q(container, ".v2-mind-region-outline")).not.toBeNull();
    expect(window.localStorage.getItem(MIND_KEY)).toBe(serializeMindSet(smallBoard()));
    pointer("Up", window, 20, 200, "mouse");
    expect(order(stored())[0]).toBe("loose");
    expect(seen.current.said?.text).toBe("Moved loose, now 1 of 3.");
    expect(undoOf(container).getAttribute("aria-label")).toBe(undoLabel("moved loose"));
    fireEvent.click(undoOf(container));
    expect(order(stored())).toEqual(["making", "people", "loose"]);
  });

  test("a finger holds it first; before that it is a scroll, and Esc puts it back", () => {
    const { container } = mount();
    laidOut(container, false);
    pointer("Down", head(container, "loose"), 20, 390);
    pointer("Move", window, 20, 340);
    expect(q(container, ".v2-mind-region-outline")).toBeNull();
    pointer("Up", window, 20, 340);
    pointer("Down", head(container, "loose"), 20, 390);
    act(() => vi.advanceTimersByTime(LONG_PRESS_MS));
    pointer("Move", window, 20, 330);
    expect(q(document.body, ".v2-mind-ghost-verb").textContent).toBe("Before people");
    fireEvent.keyDown(window, { key: "Escape" });
    pointer("Up", window, 20, 330);
    expect(order(stored())).toEqual(["making", "people", "loose"]);
    pointer("Down", head(container, "loose"), 20, 390);
    act(() => vi.advanceTimersByTime(LONG_PRESS_MS));
    pointer("Move", window, 20, 330);
    pointer("Up", window, 20, 330);
    expect(order(stored())).toEqual(["making", "loose", "people"]);
  });

  test("the corner changes the width, and a press on the header's own buttons drags nothing", () => {
    const { container } = mount();
    laidOut(container, true);
    const corner = q(container, '[data-mind-region="making"] > [data-mind-region-size]');
    pointer("Down", corner, 785, 395, "mouse");
    pointer("Move", window, 590, 395, "mouse");
    expect(q(document.body, ".v2-mind-ghost-verb").textContent).toBe("Half wide");
    pointer("Up", window, 590, 395, "mouse");
    expect(place(stored(), "making").cols).toBe(6);
    pointer("Down", q(container, '[data-mind-region-menu="making"]'), 700, 110, "mouse");
    pointer("Move", window, 20, 500, "mouse");
    expect(q(container, ".v2-mind-region-outline")).toBeNull();
    pointer("Up", window, 20, 500, "mouse");
  });
});

describe("a missing card", () => {
  test("offers to find its note, and points at it where it stands", () => {
    const { container, seen } = mount();
    const missing = cardOf(container, "concern:P/C.md");
    expect(missing.dataset.state).toBe("missing");
    fireEvent.click(within(missing).getByRole("button", { name: /Card menu/ }));
    fireEvent.click(within(missing).getByRole("menuitem", { name: FIND_COPY.open }));
    const sheet = within(q(container, "[role='dialog']"));
    act(() => vi.advanceTimersByTime(SHEET_GUARD_MS));
    fireEvent.change(sheet.getByRole("searchbox"), { target: { value: "nothing like it" } });
    expect(q(container, "[role='dialog']").textContent).toContain(FIND_COPY.none);
    fireEvent.change(sheet.getByRole("searchbox"), { target: { value: "c" } });
    fireEvent.click(sheet.getByRole("button", { name: /P\/moved\/C\.md/ }));
    const found = cardOf(container, "concern:P/moved/C.md");
    expect(found.dataset.state).toBe("live");
    expect(found.closest("[data-mind-region]")?.getAttribute("data-mind-region")).toBe("making");
    expect(seen.current.said?.text).toBe(foundSentence("C"));
    fireEvent.click(undoOf(container));
    expect(cardOf(container, "concern:P/C.md")).not.toBeNull();
  });

  test("room view never offers a private note", () => {
    const { container, seen } = mount();
    act(() => seen.current.setRoom(true));
    // Ada's own card is taken off, so her note would be there to find.
    act(() => {
      const set = stored();
      window.localStorage.setItem(MIND_KEY, JSON.stringify({ ...set, cards: set.cards.filter((card) => card.id !== "concern:People/D.md") }));
      window.dispatchEvent(new StorageEvent("storage", { key: MIND_KEY }));
    });
    const missing = cardOf(container, "concern:P/C.md");
    fireEvent.click(within(missing).getByRole("button", { name: /Card menu/ }));
    fireEvent.click(within(missing).getByRole("menuitem", { name: FIND_COPY.open }));
    fireEvent.change(within(q(container, "[role='dialog']")).getByRole("searchbox"), { target: { value: "Ada" } });
    expect(q(container, "[role='dialog']").textContent).not.toContain("Ada Placeholder");
  });
});

test("the pane menu offers the Mind's Undo by its step, takes it back, and keeps the focus", () => {
  const { container, seen } = mount();
  expect(seen.current.undoStep?.()).toBeNull();
  pointer("Down", cardOf(container, "concern:P/B.md"), 300, 200);
  pointer("Move", window, 100, 200);
  pointer("Up", window, 100, 200);
  const step = seen.current.undoStep?.();
  expect(step?.label).toBe(undoLabel("muted Thing B"));
  const picked = vi.fn();
  const menu = render(
    createElement(PaneMenu, {
      paneId: "mind",
      title: "Mind",
      target: "wide",
      desk: EMPTY_TILE_SET,
      itemsFor: () => [{ id: "mind-undo", group: "own" as const, label: step?.label ?? "", run: () => step?.run() }],
      onPick: picked,
    }),
  );
  const button = q(menu.container, ".v2-frame-menu-button");
  fireEvent.click(button);
  fireEvent.click(within(menu.container).getByRole("menuitem", { name: undoLabel("muted Thing B") }));
  expect(picked).not.toHaveBeenCalled();
  expect(stored().muted).not.toContain("P/B.md");
  expect(document.activeElement).toBe(button);
});
