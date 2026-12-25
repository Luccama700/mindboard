// Lane F, after review (23 Dec): the fixes to the three moves, the hints and
// what is said, each pinned against the real Mind where it can be.
//
// 1. Step 1 ("file") counts a move only when the card changed region: a
//    reorder inside its own region, or a resize, is not filing.
// 2. A finished or skipped move is said through the Mind's provider, so it
//    reaches the desk's one live region.
// 3. Hints wait only while the offer is on screen or the moves run, and some
//    count as used once the person does what they teach.
// 4. "Reset sample" puts the sample back as it started, only on the sample.
//
// EVERYTHING HERE IS INVENTED. JSX would need a .tsx file, hence createElement.

import { act, cleanup, fireEvent, render, within } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { sampleDesk } from "@/app/lib/v2/fixtures/sample-desk";
import { SAMPLE_SHORT_FILM, sampleMind } from "@/app/lib/v2/fixtures/sample-mind";
import { refKey } from "@/app/lib/v2/mind/parse";
import type { MindScreenData, MindSet } from "@/app/lib/v2/mind/types";
import { EMPTY_TILE_SET, setCurrent, type PaneId } from "@/app/lib/v2/tiles";
import { MindProvider } from "@/app/v2/_components/mind/context";
import * as mindCopy from "@/app/v2/_components/mind/copy";
import { MIND_COPY } from "@/app/v2/_components/mind/copy";
import { MindBoardView, SHEET_GUARD_MS } from "@/app/v2/_components/mind/mind-pane";
import { MIND_EVENT, MIND_SAMPLE_STORAGE_KEY as MIND_STORAGE_KEY } from "@/app/v2/_components/mind/use-mind-board";
import { DeskClient } from "@/app/v2/_desk/desk-client";
import { shortLength } from "@/app/v2/_desk/heads-up";
import { MindSaidBridge } from "@/app/v2/_desk/workspace";
import { HELP_COPY, MOVES_COPY } from "@/app/v2/_desk/tutorial/copy";
import { helpPage, resetSample } from "@/app/v2/_desk/tutorial/help";
import { FirstHint, hintFor } from "@/app/v2/_desk/tutorial/hints";
import { MovesCard } from "@/app/v2/_desk/tutorial/moves-card";
import {
  FIRST_MOVES,
  MOVES_KEY,
  finishes,
  parseMoves,
  serializeMoves,
  type MovesState,
} from "@/app/v2/_desk/tutorial/moves";
import { dispatchMoves, resetMovesMemory } from "@/app/v2/_desk/tutorial/store";

const NOW = "2026-04-20T10:20:00Z";

// ------------------------------------------------------------- the board

const DATA: MindScreenData = {
  vaultReadAt: "2026-04-20T09:12:00Z",
  concerns: [
    { path: "Projects/Short film.md", title: "Short film", role: "projects", touchedAt: null, nextStep: null },
    { path: "Projects/Zine.md", title: "Zine", role: "projects", touchedAt: null, nextStep: null },
    { path: "Areas/Garden.md", title: "Garden", role: "areas", touchedAt: null, nextStep: null },
  ],
  groups: [],
  ideas: [],
  initial: null,
};

function board(): MindSet {
  return {
    version: 1,
    regions: [
      { id: "making", name: "making", col: 1, row: 1, cols: 8, private: false, collapsed: false },
      { id: "later", name: "later", col: 9, row: 1, cols: 4, private: false, collapsed: false },
    ],
    cards: [
      { id: "a", ref: { kind: "concern", path: "Projects/Short film.md" }, region: "later", index: 0, size: 1, placedBy: "auto" },
      { id: "b", ref: { kind: "concern", path: "Projects/Zine.md" }, region: "making", index: 0, size: 1, placedBy: "auto" },
      { id: "c", ref: { kind: "concern", path: "Areas/Garden.md" }, region: "making", index: 1, size: 1, placedBy: "auto" },
    ],
    tray: [],
    links: {},
    muted: [],
  };
}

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
  resetMovesMemory();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  under = null;
});

function down(element: Element, x = 0, y = 0) {
  act(() => {
    fireEvent.pointerDown(element, { pointerId: 7, pointerType: "mouse", clientX: x, clientY: y, button: 0 });
  });
}
function move(x: number, y: number, over: Element | null) {
  under = over;
  act(() => {
    fireEvent.pointerMove(window, { pointerId: 7, pointerType: "mouse", clientX: x, clientY: y });
  });
}
function up() {
  act(() => {
    fireEvent.pointerUp(window, { pointerId: 7, pointerType: "mouse" });
  });
}

/** The Mind and the moves card, under one provider, as the workspace mounts them. */
function mountMind() {
  return render(
    createElement(
      MindProvider,
      null,
      createElement(MindBoardView, { data: { ...DATA, initial: board() }, now: NOW }),
      createElement(MovesCard, { mindShown: true, phone: false }),
    ),
  );
}

const card = (container: HTMLElement, id: string) => container.querySelector(`[data-mind-card="${id}"]`) as HTMLElement;
const region = (container: HTMLElement, id: string) => container.querySelector(`[data-mind-region="${id}"]`) as HTMLElement;
const movesCard = (container: HTMLElement) => container.querySelector(".v2-moves") as HTMLElement | null;
const stepShown = (container: HTMLElement) => movesCard(container)?.dataset.step ?? null;
const saved = (): MovesState => parseMoves(window.localStorage.getItem(MOVES_KEY)).state;

function startMoves(container: HTMLElement) {
  fireEvent.click(within(movesCard(container) as HTMLElement).getByRole("button", { name: MOVES_COPY.showMe }));
  expect(stepShown(container)).toBe("file");
}

// ===========================================================================

const regionOf = (container: HTMLElement, id: string) =>
  card(container, id).closest("[data-mind-region]")?.getAttribute("data-mind-region") ?? null;

describe("1. step 1 counts only a card that changed region", () => {
  test("a reorder inside its own region by the keyboard does not finish it", () => {
    const { container } = mountMind();
    startMoves(container);
    const zine = card(container, "b");
    zine.focus();
    fireEvent.keyDown(zine, { key: " " });
    fireEvent.keyDown(card(container, "b"), { key: "ArrowDown" });
    fireEvent.keyDown(card(container, "b"), { key: " " });
    // The reorder happened: Zine is now after Garden, still in making.
    expect(regionOf(container, "b")).toBe("making");
    const order = [...region(container, "making").querySelectorAll("[data-mind-card]")].map((n) =>
      n.getAttribute("data-mind-card"),
    );
    expect(order).toEqual(["c", "b"]);
    expect(stepShown(container)).toBe("file");
  });

  test("a reorder inside its own region by drag does not finish it", () => {
    const { container } = mountMind();
    startMoves(container);
    down(card(container, "c"));
    move(30, 0, region(container, "making"));
    up();
    expect(regionOf(container, "c")).toBe("making");
    expect(stepShown(container)).toBe("file");
  });

  test("Move to... the region it is already in does not finish it", () => {
    vi.useFakeTimers();
    const { container } = mountMind();
    startMoves(container);
    fireEvent.click(within(card(container, "b")).getByRole("button", { name: /Card menu/ }));
    fireEvent.click(within(card(container, "b")).getByRole("menuitem", { name: MIND_COPY.moveTo }));
    act(() => vi.advanceTimersByTime(SHEET_GUARD_MS));
    const own = within(container.querySelector("[role='dialog']") as HTMLElement).queryByRole("button", {
      name: mindCopy.fileLabel("making"),
    });
    if (own !== null) fireEvent.click(own);
    expect(regionOf(container, "b")).toBe("making");
    expect(stepShown(container)).toBe("file");
  });

  test("a move into another region still finishes it, by the keyboard, and right after an Undo", () => {
    const { container } = mountMind();
    startMoves(container);
    // A reorder, then Undo: neither counts.
    const zine = card(container, "b");
    zine.focus();
    fireEvent.keyDown(zine, { key: " " });
    fireEvent.keyDown(card(container, "b"), { key: "ArrowDown" });
    fireEvent.keyDown(card(container, "b"), { key: " " });
    fireEvent.click(container.querySelector("[data-mind-undo]") as HTMLElement);
    expect(stepShown(container)).toBe("file");
    // Short film from later into making counts.
    const film = card(container, "a");
    film.focus();
    fireEvent.keyDown(film, { key: " " });
    fireEvent.keyDown(card(container, "a"), { key: "ArrowLeft" });
    fireEvent.keyDown(card(container, "a"), { key: " " });
    expect(regionOf(container, "a")).toBe("making");
    expect(stepShown(container)).toBe("pile");
  });

  test("on a board saved from an earlier visit, the first move is read the same way", () => {
    const saved: MindSet = board();
    window.localStorage.setItem(MIND_STORAGE_KEY, JSON.stringify(saved));
    const { container } = mountMind();
    startMoves(container);
    down(card(container, "a"));
    move(30, 0, region(container, "making"));
    up();
    expect(stepShown(container)).toBe("pile");
  });

  test("the rule itself: a resize (told as move, same region) is not filing; unknown counts", () => {
    const moved = (from: string | undefined, to: string) =>
      finishes("file", { op: "move", event: { kind: "move", region: to }, from });
    expect(moved("making", "making")).toBe(false);
    expect(moved("later", "making")).toBe(true);
    expect(moved(undefined, "making")).toBe(true);
    expect(finishes("file", { op: "move", event: { kind: "file", region: "later" }, from: "later" })).toBe(false);
    expect(finishes("file", { op: "place", event: { kind: "place", region: "later" }, from: undefined })).toBe(true);
  });
});

describe("3. hints wait only on what is on screen, and count as used", () => {
  test("a desk that does not show the Mind gets its hints before the offer is ever answered", () => {
    const shown = new Set<PaneId>(["today", "calendar"]);
    expect(hintFor(shown, [], { seen: false, at: null })?.id).toBe("calendar");
    // The offer shows only with the Mind: then the hints wait.
    expect(hintFor(new Set<PaneId>(["mind", "calendar"]), [], { seen: false, at: null })).toBeNull();
    expect(hintFor(shown, [], { seen: true, at: 1 })).toBeNull();
  });

  test("on the real desk, the Mind's first open offers the three moves, and the hints wait", () => {
    stubMedia(2000);
    const { container } = render(createElement(DeskClient, { data: sampleDesk(null), initial: EMPTY_TILE_SET, date: null }));
    expect(EMPTY_TILE_SET.current).toBe("mind");
    expect(container.querySelector(".v2-moves")?.getAttribute("data-step")).toBe("offer");
    expect(document.querySelectorAll(".v2-hint")).toHaveLength(0);
  });

  test("on the real desk opened on Today, a hint shows on first open", () => {
    stubMedia(2000);
    const today = setCurrent(EMPTY_TILE_SET, "today");
    const { container } = render(createElement(DeskClient, { data: sampleDesk(null), initial: today, date: null }));
    expect(container.querySelector(".v2-moves")).toBeNull();
    expect(document.querySelectorAll(".v2-hint").length).toBeGreaterThan(0);
  });

  test("placing a thing from the tray uses the Mind's hint", () => {
    render(createElement(MovesCard, { mindShown: false, phone: false }));
    act(() => {
      window.dispatchEvent(
        new CustomEvent(MIND_EVENT, { detail: { op: "place", via: "drag", event: { kind: "place", card: "x", region: "making" } } }),
      );
    });
    expect(saved().hints).toContain("mind");
  });

  test("focusing a concern on the Mind uses the Calendar's hint", () => {
    dispatchMoves({ type: "notNow" });
    const shown = new Set<PaneId>(["calendar"]);
    const { container } = render(
      createElement(
        MindProvider,
        null,
        createElement(MindBoardView, { data: { ...DATA, initial: board() }, now: NOW }),
        createElement(FirstHint, { shown }),
      ),
    );
    expect(container.querySelector('.v2-hint[data-hint="calendar"]')).not.toBeNull();
    const film = card(container, "a");
    film.focus();
    fireEvent.keyDown(film, { key: "Enter" });
    expect(saved().hints).toContain("calendar");
    expect(container.querySelector('.v2-hint[data-hint="calendar"]')).toBeNull();
  });

  test("pressing a part of the heads-up line uses Today's hint", () => {
    stubMedia(2000);
    const { container } = render(createElement(DeskClient, { data: sampleDesk(null), initial: EMPTY_TILE_SET, date: null }));
    const part = container.querySelector(".v2-headsup-go") as HTMLElement | null;
    expect(part).not.toBeNull();
    fireEvent.click(part as HTMLElement);
    expect(saved().hints).toContain("today");
  });
});

describe("2. a finished or skipped move is said, through the Mind's provider", () => {
  function mountSaying() {
    const heard: Array<string | null> = [];
    const onSaid = (text: string | null) => heard.push(text);
    const view = render(
      createElement(
        MindProvider,
        null,
        createElement(MindSaidBridge, { onSaid }),
        createElement(MindBoardView, { data: { ...DATA, initial: board() }, now: NOW }),
        createElement(MovesCard, { mindShown: true, phone: false }),
      ),
    );
    return { ...view, heard };
  }
  const settle = () => act(() => vi.runOnlyPendingTimers());

  test("each step done is handed to the desk, joined to the Mind's own sentence", () => {
    vi.useFakeTimers();
    const { container, heard } = mountSaying();
    startMoves(container);
    const film = card(container, "a");
    film.focus();
    fireEvent.keyDown(film, { key: " " });
    fireEvent.keyDown(card(container, "a"), { key: "ArrowLeft" });
    fireEvent.keyDown(card(container, "a"), { key: " " });
    settle();
    const last = heard[heard.length - 1] ?? "";
    expect(last).toMatch(/Short film/);
    expect(last.endsWith("Move 1 done.")).toBe(true);

    fireEvent.keyDown(card(container, "b"), { key: "p" });
    settle();
    expect(heard[heard.length - 1]?.endsWith("Move 2 done.")).toBe(true);

    fireEvent.keyDown(container.querySelector("[data-mind-pane]") as HTMLElement, { key: "z" });
    settle();
    expect(heard[heard.length - 1]).toContain(`Move 3 done. ${MOVES_COPY.closing}`);
    // The card itself is still no live region.
    expect(movesCard(container)?.closest("[aria-live]")).toBeNull();
  });

  test("a move that does not finish the step says only the Mind's sentence", () => {
    vi.useFakeTimers();
    const { container, heard } = mountSaying();
    startMoves(container);
    fireEvent.keyDown(card(container, "b"), { key: "p" });
    settle();
    expect(heard.some((text) => text?.includes("done."))).toBe(false);
  });

  test("Skip says so", () => {
    const { container, heard } = mountSaying();
    startMoves(container);
    fireEvent.click(within(movesCard(container) as HTMLElement).getByRole("button", { name: MOVES_COPY.skip }));
    expect(heard[heard.length - 1]).toBe(MOVES_COPY.skipped);
  });

  test("nothing is said on a mount, nor for a change another tab made", () => {
    vi.useFakeTimers();
    window.localStorage.setItem(MOVES_KEY, serializeMoves({ ...FIRST_MOVES, seen: true, at: 1 }));
    const { heard } = mountSaying();
    act(() => {
      window.localStorage.setItem(MOVES_KEY, serializeMoves({ ...FIRST_MOVES, seen: true, at: 2 }));
      window.dispatchEvent(new StorageEvent("storage", { key: MOVES_KEY }));
    });
    settle();
    expect(heard).toEqual([]);
  });
});

describe("4. Practice on the sample, and Reset sample", () => {
  const sampleOnDesk = () => ({ ...sampleDesk(null), mind: sampleMind() });
  const openHelp = (container: HTMLElement) =>
    fireEvent.click(within(container.querySelector(".v2-desk-rail") as HTMLElement).getByRole("button", { name: HELP_COPY.buttonName }));
  const rail = (container: HTMLElement) => within(container.querySelector(".v2-desk-rail") as HTMLElement);

  test("offered on the sample, behind one confirming step; Keep it changes nothing", () => {
    stubMedia(2000);
    const reload = vi.spyOn(helpPage, "reload").mockImplementation(() => {});
    window.localStorage.setItem(MIND_STORAGE_KEY, JSON.stringify(board()));
    const { container } = render(createElement(DeskClient, { data: sampleOnDesk(), initial: EMPTY_TILE_SET, date: null }));
    openHelp(container);
    expect(rail(container).getByRole("heading", { name: HELP_COPY.sampleHead })).toBeTruthy();
    fireEvent.click(rail(container).getByRole("button", { name: HELP_COPY.reset }));
    fireEvent.click(rail(container).getByRole("button", { name: HELP_COPY.resetNo }));
    expect(window.localStorage.getItem(MIND_STORAGE_KEY)).not.toBeNull();
    fireEvent.click(rail(container).getByRole("button", { name: HELP_COPY.reset }));
    fireEvent.click(rail(container).getByRole("button", { name: HELP_COPY.resetYes }));
    expect(window.localStorage.getItem(MIND_STORAGE_KEY)).toBeNull();
    expect(reload).toHaveBeenCalledTimes(1);
    reload.mockRestore();
  });

  test("never offered off the sample, where the board in this browser is the person's own", () => {
    stubMedia(2000);
    // A Mind with no starting board of its own: the source lays one out, as
    // the live desk will. The sample desk itself carries the sample mind.
    const own = { ...sampleDesk(null), mind: { ...sampleMind(), initial: null, sample: false } };
    const { container } = render(createElement(DeskClient, { data: own, initial: EMPTY_TILE_SET, date: null }));
    openHelp(container);
    expect(rail(container).queryByRole("button", { name: HELP_COPY.reset })).toBeNull();
    expect(rail(container).queryByRole("heading", { name: HELP_COPY.sampleHead })).toBeNull();
  });

  test("the board drawn again after a reset is the sample's own: Short film is back in the tray", () => {
    const reload = vi.spyOn(helpPage, "reload").mockImplementation(() => {});
    const tray = (container: HTMLElement) =>
      container.querySelector(`[data-mind-tray-item="${refKey({ kind: "concern", path: SAMPLE_SHORT_FILM })}"]`);
    const mount = () =>
      render(createElement(MindProvider, null, createElement(MindBoardView, { data: sampleMind(), now: NOW })));
    const first = mount();
    down(tray(first.container) as HTMLElement);
    move(30, 0, region(first.container, "making"));
    up();
    expect(tray(first.container)).toBeNull();
    first.unmount();
    // Drawn again without a reset, the move is kept.
    const kept = mount();
    expect(tray(kept.container)).toBeNull();
    kept.unmount();
    expect(resetSample()).toBe(true);
    const again = mount();
    expect(tray(again.container)).not.toBeNull();
    reload.mockRestore();
  });

  test("a saved board of a newer version is never removed", () => {
    const reload = vi.spyOn(helpPage, "reload").mockImplementation(() => {});
    const newer = JSON.stringify({ ...board(), version: 99 });
    window.localStorage.setItem(MIND_STORAGE_KEY, newer);
    expect(resetSample()).toBe(false);
    expect(window.localStorage.getItem(MIND_STORAGE_KEY)).toBe(newer);
    expect(reload).not.toHaveBeenCalled();
    reload.mockRestore();
  });
});

describe("5. the heads-up line is short, in two halves", () => {
  test("lengths are said short, as in the plan's example", () => {
    expect(shortLength(40)).toBe("40 min");
    expect(shortLength(60)).toBe("1 h");
    expect(shortLength(70)).toBe("1 h 10 min");
    expect(shortLength(0)).toBe("");
  });

  test("now and next, then what waits and how fresh: one sentence, two rows", () => {
    stubMedia(390);
    const { container } = render(createElement(DeskClient, { data: sampleDesk(null), initial: EMPTY_TILE_SET, date: null }));
    const line = container.querySelector(".v2-headsup-compact .v2-headsup-line") as HTMLElement;
    const rows = [...line.querySelectorAll(".v2-headsup-row")].map((row) =>
      [...row.querySelectorAll("[data-part]")].map((part) => part.getAttribute("data-part")),
    );
    expect(rows[0]).toEqual(["clock", "next"]);
    expect(rows[1]?.every((key) => ["asks", "vault", "calendar"].includes(key ?? ""))).toBe(true);
    // Still read as one sentence, each part once, spaced.
    expect(line.textContent).not.toMatch(/\.\S/);
  });
});
