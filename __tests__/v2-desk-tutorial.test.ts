// Lane F: the heads-up line, the Elsewhere rail, the ?, the three moves and
// the first-open hints (PLAN.md sections 4.1, 6 and 7).
//
// EACH MOVE FINISHES ON THE ENGINE EVENT. The moves are driven through the
// real Mind pane (lane E's MindBoardView on lane D's engine) by a drag, by the
// menu and by the keyboard, and the card is read after each: the step moves on
// whichever path made the change.
//
// WHAT IS NOT PINNED HERE. jsdom lays nothing out, so where the line, the
// hint and the card sit on a screen is the renders' to show. The pointer is a
// MouseEvent subclass and what is under it is stubbed, as in v2-mind-pane.
//
// EVERYTHING HERE IS INVENTED. JSX would need a .tsx file, hence createElement.

import { act, cleanup, fireEvent, render, within } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { sampleDesk } from "@/app/lib/v2/fixtures/sample-desk";
import { SAMPLE_BUS_IDEA, SAMPLE_SHORT_FILM, sampleMind } from "@/app/lib/v2/fixtures/sample-mind";
import { refKey } from "@/app/lib/v2/mind/parse";
import type { MindScreenData, MindSet } from "@/app/lib/v2/mind/types";
import { EMPTY_TILE_SET, arrangementOf, openPanes, setCurrent, type PaneId } from "@/app/lib/v2/tiles";
import type { FeedStatus } from "@/app/lib/v2/types";
import type { Stop } from "@/app/lib/v2/view/today";
import { MindProvider, useMind, type MindContextValue } from "@/app/v2/_components/mind/context";
import * as mindCopy from "@/app/v2/_components/mind/copy";
import { MIND_COPY } from "@/app/v2/_components/mind/copy";
import { MindBoardView, SHEET_GUARD_MS } from "@/app/v2/_components/mind/mind-pane";
import { PILE_HOLD_MS } from "@/app/v2/_components/mind/use-card-drag";
import { MIND_EVENT } from "@/app/v2/_components/mind/use-mind-board";
import { DeskClient } from "@/app/v2/_desk/desk-client";
import { HEADS_UP_SLOT, headsUpLine, headsUpParts, type HeadsUpInput } from "@/app/v2/_desk/heads-up";
import { MindSaidBridge } from "@/app/v2/_desk/workspace";
import { ELSEWHERE, HEADS_UP_COPY, HELP_COPY, HINTS, MOVES_COPY } from "@/app/v2/_desk/tutorial/copy";
import { HelpButton } from "@/app/v2/_desk/tutorial/help";
import { FirstHint, hintFor } from "@/app/v2/_desk/tutorial/hints";
import { MovesCard } from "@/app/v2/_desk/tutorial/moves-card";
import {
  FIRST_MOVES,
  MOVES_KEY,
  finishes,
  movesReducer,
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

function box(element: Element, rect = { left: 0, top: 0, width: 200, height: 80 }) {
  element.getBoundingClientRect = () =>
    ({ ...rect, right: rect.left + rect.width, bottom: rect.top + rect.height, x: rect.left, y: rect.top, toJSON() {} }) as DOMRect;
}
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

describe("the three moves, through the real Mind", () => {
  test("by drag: file into a region, pile on a card, then Undo", () => {
    vi.useFakeTimers();
    const { container } = mountMind();
    startMoves(container);

    down(card(container, "a"));
    move(30, 0, region(container, "making"));
    up();
    expect(stepShown(container)).toBe("pile");

    const zine = card(container, "b");
    box(zine);
    down(card(container, "c"));
    move(100, 40, zine);
    act(() => vi.advanceTimersByTime(PILE_HOLD_MS));
    up();
    expect(stepShown(container)).toBe("undo");

    fireEvent.click(container.querySelector("[data-mind-undo]") as HTMLElement);
    expect(stepShown(container)).toBe("closing");
    expect(movesCard(container)?.textContent).toContain(MOVES_COPY.closing);
    expect(saved().done).toBe(true);
  });

  test("by the menu: Move to..., Pile with..., then the Undo button", () => {
    vi.useFakeTimers();
    const { container } = mountMind();
    startMoves(container);

    fireEvent.click(within(card(container, "a")).getByRole("button", { name: /Card menu/ }));
    fireEvent.click(within(card(container, "a")).getByRole("menuitem", { name: MIND_COPY.moveTo }));
    act(() => vi.advanceTimersByTime(SHEET_GUARD_MS));
    fireEvent.click(
      within(container.querySelector("[role='dialog']") as HTMLElement).getByRole("button", {
        name: mindCopy.fileLabel("making"),
      }),
    );
    expect(stepShown(container)).toBe("pile");

    fireEvent.click(within(card(container, "c")).getByRole("button", { name: /Card menu/ }));
    fireEvent.click(within(card(container, "c")).getByRole("menuitem", { name: MIND_COPY.pileWith }));
    act(() => vi.advanceTimersByTime(SHEET_GUARD_MS));
    fireEvent.click(
      within(container.querySelector("[role='dialog']") as HTMLElement).getByRole("button", {
        name: mindCopy.pileLabel("Zine"),
      }),
    );
    expect(stepShown(container)).toBe("undo");

    fireEvent.click(container.querySelector("[data-mind-undo]") as HTMLElement);
    expect(stepShown(container)).toBe("closing");
  });

  test("by the keyboard: Space, an arrow and Space, then p, then z", () => {
    const { container } = mountMind();
    startMoves(container);

    const film = card(container, "a");
    film.focus();
    fireEvent.keyDown(film, { key: " " });
    fireEvent.keyDown(card(container, "a"), { key: "ArrowLeft" });
    fireEvent.keyDown(card(container, "a"), { key: " " });
    expect(stepShown(container)).toBe("pile");

    fireEvent.keyDown(card(container, "b"), { key: "p" });
    expect(stepShown(container)).toBe("undo");

    fireEvent.keyDown(container.querySelector("[data-mind-pane]") as HTMLElement, { key: "z" });
    expect(stepShown(container)).toBe("closing");
  });

  test("on the sample mind, as worded: Short film from the tray into making, the idea onto it, Undo", () => {
    vi.useFakeTimers();
    const { container } = render(
      createElement(
        MindProvider,
        null,
        createElement(MindBoardView, { data: sampleMind(), now: NOW }),
        createElement(MovesCard, { mindShown: true, phone: false }),
      ),
    );
    startMoves(container);

    const film = container.querySelector(`[data-mind-tray-item="${refKey({ kind: "concern", path: SAMPLE_SHORT_FILM })}"]`) as HTMLElement;
    expect(film.textContent).toContain("Short film");
    down(film);
    move(30, 0, region(container, "making"));
    up();
    expect(stepShown(container)).toBe("pile");

    const idea = card(container, refKey(SAMPLE_BUS_IDEA));
    fireEvent.click(within(idea).getByRole("button", { name: /Card menu/ }));
    fireEvent.click(within(idea).getByRole("menuitem", { name: MIND_COPY.pileWith }));
    act(() => vi.advanceTimersByTime(SHEET_GUARD_MS));
    fireEvent.click(
      within(container.querySelector("[role='dialog']") as HTMLElement).getByRole("button", {
        name: mindCopy.pileLabel("Short film"),
      }),
    );
    expect(stepShown(container)).toBe("undo");

    fireEvent.click(container.querySelector("[data-mind-undo]") as HTMLElement);
    expect(stepShown(container)).toBe("closing");
  });

  test("a step listens only for its own event: an Undo first does not skip ahead", () => {
    const { container } = mountMind();
    startMoves(container);
    fireEvent.keyDown(card(container, "b"), { key: "p" });
    expect(stepShown(container)).toBe("file");
    fireEvent.click(container.querySelector("[data-mind-undo]") as HTMLElement);
    expect(stepShown(container)).toBe("file");
  });
});

describe("the offer, Skip and the replay", () => {
  test("is offered once, on the Mind, and Not now puts it away for good", () => {
    const { container, rerender } = render(createElement(MovesCard, { mindShown: false, phone: false }));
    expect(movesCard(container)).toBeNull();
    rerender(createElement(MovesCard, { mindShown: true, phone: false }));
    expect(movesCard(container)?.textContent).toContain(MOVES_COPY.offer);
    fireEvent.click(within(movesCard(container) as HTMLElement).getByRole("button", { name: MOVES_COPY.notNow }));
    expect(movesCard(container)).toBeNull();
    expect(saved().seen).toBe(true);
    cleanup();
    const again = render(createElement(MovesCard, { mindShown: true, phone: false }));
    expect(movesCard(again.container)).toBeNull();
  });

  test("Skip counts as done", () => {
    const { container } = render(createElement(MovesCard, { mindShown: true, phone: false }));
    startMoves(container);
    fireEvent.click(within(movesCard(container) as HTMLElement).getByRole("button", { name: MOVES_COPY.skip }));
    expect(movesCard(container)).toBeNull();
    expect(saved()).toMatchObject({ seen: true, done: true, at: null });
  });

  test("the phone says hold and pick, not drag", () => {
    const { container } = render(createElement(MovesCard, { mindShown: true, phone: true }));
    startMoves(container);
    expect(movesCard(container)?.textContent).toContain(MOVES_COPY.steps.file.phone);
  });

  test("? replays the moves after they were done, from step one", () => {
    dispatchMoves({ type: "skip" });
    const { container } = render(
      createElement("div", null, createElement(HelpButton, { where: "rail" }), createElement(MovesCard, { mindShown: true, phone: false })),
    );
    expect(movesCard(container)).toBeNull();
    const button = within(container).getByRole("button", { name: HELP_COPY.buttonName });
    expect(button.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(button);
    expect(button.getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(within(container).getByRole("button", { name: HELP_COPY.replay }));
    expect(stepShown(container)).toBe("file");
    expect(button.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(button);
  });

  test("Esc closes the ? panel and gives the focus back", () => {
    const { container } = render(createElement(HelpButton, { where: "compact", elsewhere: true }));
    const button = within(container).getByRole("button", { name: HELP_COPY.buttonName });
    fireEvent.click(button);
    const panel = container.querySelector(".v2-help-panel") as HTMLElement;
    expect(panel.hidden).toBe(false);
    expect(within(panel.querySelector(".v2-help-elsewhere") as HTMLElement).getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual(
      ELSEWHERE.map((page) => page.href),
    );
    fireEvent.keyDown(panel, { key: "Escape" });
    expect(panel.hidden).toBe(true);
    expect(document.activeElement).toBe(button);
  });
});

describe("the moves' state", () => {
  test("each step finishes on its own engine event, whatever the path", () => {
    expect(finishes("file", { op: "move", event: { kind: "move" } })).toBe(true);
    expect(finishes("file", { op: "place", event: { kind: "place" } })).toBe(true);
    expect(finishes("file", { op: "move", event: null })).toBe(false);
    expect(finishes("pile", { op: "place", event: { kind: "pile" } })).toBe(true);
    expect(finishes("pile", { op: "move", event: { kind: "move" } })).toBe(false);
    expect(finishes("undo", { op: "undo", event: null })).toBe(true);
    expect(finishes("undo", { op: "pile", event: { kind: "pile" } })).toBe(false);
  });

  test("events while not running change nothing", () => {
    const state = movesReducer(FIRST_MOVES, { type: "signal", signal: { op: "undo", event: null } });
    expect(state).toBe(FIRST_MOVES);
  });

  test("round-trips, and reads garbage as a fresh start", () => {
    const state: MovesState = { version: 1, seen: true, done: false, at: 2, hints: ["calendar"] };
    expect(parseMoves(serializeMoves(state))).toEqual({ kind: "ok", state });
    for (const text of ["", "{", "null", "[]", '"x"', '{"version":0}', '{"version":"1"}']) {
      expect(parseMoves(text).kind, text).toBe("fresh");
    }
    expect(parseMoves('{"version":1,"at":99,"hints":[1,"a","a"]}').state).toMatchObject({ at: null, hints: ["a"] });
  });

  test("a newer saved version is never written over", () => {
    const newer = JSON.stringify({ version: 2, something: "kept" });
    window.localStorage.setItem(MOVES_KEY, newer);
    expect(parseMoves(newer)).toMatchObject({ kind: "newer", state: { seen: true } });
    dispatchMoves({ type: "show" });
    dispatchMoves({ type: "dismissHint", id: "calendar" });
    expect(window.localStorage.getItem(MOVES_KEY)).toBe(newer);
  });

  test("the store hears the Mind's events on window", () => {
    const { container } = render(createElement(MovesCard, { mindShown: true, phone: false }));
    startMoves(container);
    act(() => {
      window.dispatchEvent(new CustomEvent(MIND_EVENT, { detail: { op: "move", via: "drag", event: { kind: "move" } } }));
    });
    expect(stepShown(container)).toBe("pile");
  });
});

describe("first-open hints", () => {
  const seen = { seen: true, at: null };

  test("one at a time, for a pane on screen, never while the moves run or their offer shows", () => {
    const shown = new Set<PaneId>(["calendar", "today"]);
    expect(hintFor(shown, [], seen)?.id).toBe("calendar");
    expect(hintFor(shown, ["calendar"], seen)?.id).toBe("today");
    expect(hintFor(shown, ["calendar", "today"], seen)).toBeNull();
    // The offer waits for the Mind: only with the Mind on screen does it hold the hints back.
    expect(hintFor(new Set<PaneId>(["mind", "calendar"]), [], { seen: false, at: null })).toBeNull();
    expect(hintFor(shown, [], { seen: true, at: 0 })).toBeNull();
  });

  test("dismissed once, gone for good, and ? brings them back", () => {
    dispatchMoves({ type: "notNow" });
    const shown = new Set<PaneId>(["calendar"]);
    const { container } = render(
      createElement("div", null, createElement(FirstHint, { shown }), createElement(HelpButton, { where: "rail" })),
    );
    const hint = container.querySelector(".v2-hint") as HTMLElement;
    expect(hint.textContent).toContain(HINTS.find((h) => h.id === "calendar")?.text);
    expect(hint.getAttribute("role")).toBeNull();
    expect(hint.closest("[aria-live]")).toBeNull();
    fireEvent.click(within(hint).getByRole("button"));
    expect(container.querySelector(".v2-hint")).toBeNull();
    expect(saved().hints).toEqual(["calendar"]);
    fireEvent.click(within(container).getByRole("button", { name: HELP_COPY.buttonName }));
    fireEvent.click(within(container).getByRole("button", { name: HELP_COPY.hintsAgain }));
    expect(container.querySelector(".v2-hint")).not.toBeNull();
  });
});

// ------------------------------------------------------------ the bridge

describe("the Mind's sentences reach the desk", () => {
  test("each one is handed on, and room view's clear is handed on too", () => {
    const handed: Array<string | null> = [];
    const seen = { current: null as unknown as MindContextValue };
    function Probe() {
      seen.current = useMind();
      return null;
    }
    render(
      createElement(
        MindProvider,
        null,
        createElement(Probe),
        createElement(MindSaidBridge, { onSaid: (text: string | null) => handed.push(text) }),
      ),
    );
    expect(handed).toEqual([]);
    act(() => seen.current.say?.("Moved Short film to making, 1 of 3."));
    act(() => seen.current.say?.("Moved Short film to making, 1 of 3."));
    act(() => seen.current.setRoom(true));
    expect(handed).toEqual(["Moved Short film to making, 1 of 3.", "Moved Short film to making, 1 of 3.", null]);
  });
});

// ------------------------------------------------------------- heads-up

const stop = (state: Stop["state"], title: string, start: string, end: string): Stop =>
  ({ id: title, source: "fixed", kind: "fixed", title, detail: "", full: title, start, end, identity: null, state, leaveBy: null, reason: "" }) as unknown as Stop;

const feed = (state: FeedStatus["state"], lastGoodAt: string | null): FeedStatus => ({ feed: "fd-cal", state, lastGoodAt, cause: null });

function input(over: Partial<HeadsUpInput> = {}): HeadsUpInput {
  return {
    clock: "14:20",
    stops: [stop("done", "Breakfast", "08:00", "08:30"), stop("next", "Studio call", "15:00", "15:40")],
    asks: 2,
    feeds: [feed("alive", "2026-04-20T10:12:00Z")],
    feedLabels: { "fd-cal": "Calendar" },
    vault: { readAt: "2026-04-20T09:12:00Z" },
    timeZone: "UTC",
    ...over,
  };
}

describe("the heads-up line", () => {
  test("says now, next, what waits and how fresh the vault and calendar are", () => {
    expect(headsUpLine(headsUpParts(input()))).toBe(
      "14:20. Next: Studio call at 15:00, 40 min. 2 things wait on you. Vault read 09:12. Calendar read 10:12.",
    );
  });

  test("each part but the clock names its pane", () => {
    expect(headsUpParts(input()).map((part) => [part.key, part.pane])).toEqual([
      ["clock", null],
      ["next", "today"],
      ["asks", "status"],
      ["vault", "mind"],
      ["calendar", "calendar"],
    ]);
  });

  test("says what it does not know instead of guessing", () => {
    const line = headsUpLine(
      headsUpParts(input({ stops: [], asks: 0, vault: { readAt: null }, feeds: [feed("late", "2026-04-20T07:00:00Z")] })),
    );
    expect(line).toBe(`14:20. ${HEADS_UP_COPY.nothingNext} ${HEADS_UP_COPY.vaultNever} Calendar not seen since 07:00.`);
    expect(headsUpLine(headsUpParts(input({ vault: null, feeds: [] })))).not.toMatch(/Vault|Calendar/);
    expect(headsUpLine(headsUpParts(input({ asks: 1 })))).toContain(HEADS_UP_COPY.waitOne);
  });
});

// ------------------------------------------------------------- on the desk

describe("on the desk", () => {
  function drawDesk(width: number) {
    stubMedia(width);
    return render(createElement(DeskClient, { data: sampleDesk(null), initial: EMPTY_TILE_SET, date: null }));
  }

  test("the rail carries the heads-up line, Elsewhere and the ?, and ends with appearance", () => {
    const { container } = drawDesk(2000);
    const rail = container.querySelector(".v2-desk-rail") as HTMLElement;
    const slot = rail.querySelector(`.${HEADS_UP_SLOT}`) as HTMLElement;
    expect(slot.querySelector(".v2-headsup-rail")).not.toBeNull();
    expect(rail.firstElementChild).toBe(slot);
    const elsewhere = rail.querySelector(".v2-desk-elsewhere") as HTMLElement;
    expect(within(elsewhere).getAllByRole("link").map((link) => [link.textContent, link.getAttribute("href")])).toEqual(
      // The first page has its own link under the layouts.
      ELSEWHERE.filter((page) => page.href !== "/").map((page) => [page.title, page.href]),
    );
    expect(within(rail).getByRole("button", { name: HELP_COPY.buttonName })).not.toBeNull();
    expect(rail.lastElementChild?.classList.contains("v2-rail-appearance")).toBe(true);
  });

  test("the line is never a live region, and the page keeps its one", () => {
    const { container } = drawDesk(2000);
    for (const line of container.querySelectorAll(".v2-headsup")) {
      expect(line.getAttribute("role")).toBeNull();
      expect(line.closest("[aria-live], [role='status']")).toBeNull();
    }
    expect(container.querySelectorAll("[role='status']")).toHaveLength(1);
  });

  test("nothing of lane F is inside the workspace's size container", () => {
    const { container } = drawDesk(2000);
    const work = container.querySelector(".v2-desk-work") as HTMLElement;
    expect(work.querySelector(".v2-headsup, .v2-hint, .v2-moves, .v2-help")).toBeNull();
    expect(work.parentElement?.classList.contains("v2-desk")).toBe(true);
  });

  test("the phone gets its own line, with the ? and Elsewhere", () => {
    const { container } = drawDesk(390);
    const strip = container.querySelector(".v2-guide-compact") as HTMLElement;
    expect(strip.querySelector(".v2-headsup-compact")).not.toBeNull();
    fireEvent.click(within(strip).getByRole("button", { name: HELP_COPY.buttonName }));
    expect(within(strip.querySelector(".v2-help-elsewhere") as HTMLElement).getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual(
      ELSEWHERE.map((page) => page.href),
    );
  });

  test("a part is a button only where something can take the person to its pane", () => {
    // The Mind layout, where a new desk opens since Task G: every part reaches its pane.
    const wide = drawDesk(2000).container;
    const partsOf = (root: HTMLElement) =>
      Object.fromEntries(
        [...root.querySelectorAll<HTMLElement>(".v2-headsup-part")].map((part) => [
          part.dataset.part,
          part.querySelector("button") !== null,
        ]),
      );
    expect(partsOf(wide.querySelector(".v2-desk-rail .v2-headsup") as HTMLElement)).toEqual({
      clock: false,
      next: true,
      asks: true,
      vault: true,
      calendar: true,
    });
    cleanup();
    const phone = drawDesk(390).container;
    const strip = phone.querySelector(".v2-headsup-compact") as HTMLElement;
    const tabs = new Set(
      [...phone.querySelectorAll<HTMLElement>(".v2-desk-bar [data-tab], .v2-desk-bar [data-more]")].map(
        (el) => el.dataset.tab ?? el.dataset.more,
      ),
    );
    const parts = partsOf(strip);
    const paneOf: Record<string, string> = { next: "today", asks: "status", vault: "mind", calendar: "calendar" };
    for (const [key, pane] of Object.entries(paneOf)) {
      if (key in parts) expect(parts[key], key).toBe(tabs.has(pane));
    }
  });

  test("every button part lands the focus in its pane", () => {
    // Each pane a part names that is open in the layout, on Today's and on the
    // Mind's. A closed one (the Mind on Today's, Status on the Mind's) is
    // opened through the rail, which needs a measured workspace that jsdom
    // does not lay out; that path is the rail's own, tested with it.
    for (const initial of [setCurrent(EMPTY_TILE_SET, "today"), EMPTY_TILE_SET]) {
      cleanup();
      stubMedia(2000);
      const { container } = render(createElement(DeskClient, { data: sampleDesk(null), initial, date: null }));
      for (const button of container.querySelectorAll<HTMLButtonElement>(".v2-desk-rail .v2-headsup-part button")) {
        const part = (button.closest(".v2-headsup-part") as HTMLElement).dataset.part as string;
        const pane = { next: "today", asks: "status", vault: "mind", calendar: "calendar" }[part] as string;
        const frame = document.getElementById(`v2-frame-${pane}`) as HTMLElement;
        if (!openPanes(arrangementOf(initial, initial.current, "wide").tree).includes(pane as PaneId)) continue;
        act(() => {
          fireEvent.click(button);
        });
        expect(frame.contains(document.activeElement), `${initial.current} ${part}`).toBe(true);
      }
    }
  });

  test("a part of the line takes the person to its pane", () => {
    const { container } = drawDesk(2000);
    const go = container.querySelector('.v2-desk-rail .v2-headsup-part[data-part="next"] button') as HTMLButtonElement;
    fireEvent.click(go);
    const frame = document.getElementById("v2-frame-today") as HTMLElement;
    expect(frame.contains(document.activeElement)).toBe(true);
  });
});
