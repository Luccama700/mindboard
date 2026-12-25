// Undo on the real desk: DeskClient hands the reducer's newest step to the
// Layout menu on the rail and in the phone's sheet, a press puts the
// arrangement back, the live region says what was taken back, and the focus
// never drops to the page.
//
// The review of 23 December found the engine and the menu's control in place
// but nothing passing `undo` to the menu: on the desk itself there was no Undo.
//
// Also here, because it needs the same desk: a pane closed, the page loaded
// again from what was saved, and the pane reopened from the rail comes back
// exactly where it was (D1 after a reload).
//
// JSX would need a .tsx file, hence createElement, as in the other v2 tests.

import { createElement } from "react";
import { act, cleanup, fireEvent, render, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { sampleDesk } from "@/app/lib/v2/fixtures/sample-desk";
import {
  EMPTY_TILE_SET as NEW_DESK,
  PANES,
  arrangementOf,
  decodeTileCookie,
  layoutTree,
  leafOf,
  openPanes,
  parseTileSet,
  signature,
  type Arrangement,
  type Workspace,
} from "@/app/lib/v2/tiles";
import { DESK_COPY } from "@/app/lib/v2/view/desk";
import { DeskClient } from "@/app/v2/_desk/desk-client";
import { DESK_STORAGE_KEY, cookieValue } from "@/app/v2/_desk/persist";

// These tests drive the tile engine on a desk that opens on Today, as every
// desk did before the Mind layout came on (Task G). The Mind layout is on the
// rail here too; which layout a NEW desk opens on is pinned in
// v2-mind-spine.test.ts.
const EMPTY_TILE_SET = Object.freeze({ ...NEW_DESK, current: "today" }) as typeof NEW_DESK;

vi.setConfig({ testTimeout: 15_000 });

const WIDE: Workspace = { width: 1472, height: 700 };
const REGULAR: Workspace = { width: 1226, height: 750 };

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

const realComputedStyle = window.getComputedStyle.bind(window);

/** The stage's extents, as a browser that applied the registration serializes them. */
function stubExtents() {
  vi.spyOn(window, "getComputedStyle").mockImplementation((element: Element, pseudo?: string | null) => {
    const style = realComputedStyle(element, pseudo);
    if (!element.classList.contains("v2-desk-stage")) return style;
    return new Proxy(style, {
      get(target, key) {
        if (key === "getPropertyValue") {
          return (name: string) => {
            const asked = /^--v2-(regular|wide)-(w|h)$/.exec(name);
            if (asked === null) return target.getPropertyValue(name);
            const size = asked[1] === "wide" ? WIDE : REGULAR;
            return `${asked[2] === "w" ? size.width : size.height}px`;
          };
        }
        const value = Reflect.get(target, key, target) as unknown;
        return typeof value === "function" ? (value as (...args: unknown[]) => unknown).bind(target) : value;
      },
    });
  });
}

class ReportingObserver {
  constructor(private readonly callback: () => void) {}
  observe() {
    this.callback();
  }
  unobserve() {}
  disconnect() {}
}

beforeEach(() => {
  window.localStorage.clear();
  for (const part of document.cookie.split(";")) {
    const name = part.split("=")[0]?.trim();
    if (name) document.cookie = `${name}=; Path=/v2; Max-Age=0`;
  }
  window.history.replaceState(null, "", "/v2/desk");
  vi.stubGlobal("ResizeObserver", ReportingObserver);
});

afterEach(() => {
  cleanup();
  Reflect.deleteProperty(window, "matchMedia");
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function drawDesk(initial = EMPTY_TILE_SET) {
  return render(createElement(DeskClient, { data: sampleDesk(null), initial, date: null, week: null })).container;
}

function press(element: Element | null) {
  expect(element).not.toBeNull();
  act(() => {
    fireEvent.click(element as HTMLElement);
  });
}

const titleOf = (pane: string) => PANES.find((spec) => spec.id === pane)?.title ?? pane;
const railPane = (container: HTMLElement, pane: string) =>
  container.querySelector(`.v2-desk-rail .v2-desk-pane[data-pane="${pane}"] button`);

const spoken = (container: HTMLElement) => container.querySelector('[role="status"]')?.textContent ?? "";
const saved = () => parseTileSet(window.localStorage.getItem(DESK_STORAGE_KEY) ?? "");
const railUndo = (container: HTMLElement) =>
  container.querySelector<HTMLButtonElement>('.v2-desk-rail [data-part="undo"]');

describe("Undo on the desk", () => {
  test("wide: no Undo at first; after a change the rail offers it, and a press takes the change back and says so", () => {
    stubMedia(2000);
    stubExtents();
    const container = drawDesk();
    expect(container.querySelector('[data-part="undo"]')).toBeNull();

    const before = arrangementOf(EMPTY_TILE_SET, "today", "wide");
    press(railPane(container, "ledger"));
    expect(openPanes(arrangementOf(saved(), "today", "wide").tree)).toContain("ledger");

    const undo = railUndo(container);
    expect(undo?.textContent).toBe(`Undo: opened ${titleOf("ledger")}`);
    undo?.focus();
    press(undo);

    expect(arrangementOf(saved(), "today", "wide").tree).toEqual(before.tree);
    expect(spoken(container)).toBe(`Undone: opened ${titleOf("ledger")}.`);
    // The last step is gone, and the button with it: the focus went somewhere on the desk.
    expect(railUndo(container)).toBeNull();
    expect(document.activeElement).not.toBe(document.body);
    expect(document.activeElement).not.toBeNull();
  });

  test("the focus stays on Undo while there is more to take back", () => {
    stubMedia(2000);
    stubExtents();
    const container = drawDesk();
    // Two panes the rail lists and wide Today does not have open.
    const closed = PANES.map((spec) => spec.id).filter(
      (pane) =>
        railPane(container, pane) !== null &&
        !openPanes(arrangementOf(EMPTY_TILE_SET, "today", "wide").tree).includes(pane),
    );
    const [first, second] = closed;
    press(railPane(container, first));
    press(railPane(container, second));
    const undo = railUndo(container);
    expect(undo?.textContent).toBe(`Undo: opened ${titleOf(second)}`);
    undo?.focus();
    press(undo);
    expect(spoken(container)).toBe(`Undone: opened ${titleOf(second)}.`);
    const next = railUndo(container);
    expect(next?.textContent).toBe(`Undo: opened ${titleOf(first)}`);
    expect(document.activeElement).toBe(next);
  });

  test("phone: the sheet under the top bar offers Undo after a reorder, and a press takes it back", () => {
    stubMedia(390);
    const container = drawDesk();
    const bar = container.querySelector(".v2-desk-bar") as HTMLElement;
    const toggle = within(bar).getByRole("button", { name: DESK_COPY.arrangePanesName });
    press(toggle);
    const list = document.getElementById(toggle.getAttribute("aria-controls") as string) as HTMLElement;
    const before = arrangementOf(EMPTY_TILE_SET, "today", "compact");
    press(list.querySelector('[data-pane="status"] [data-part="up"]'));
    expect(arrangementOf(saved(), "today", "compact")).not.toEqual(before);

    press(container.querySelector(".v2-desk-switch"));
    const sheet = container.querySelector(".v2-desk-menu") as HTMLElement;
    const undo = sheet.querySelector<HTMLButtonElement>('[data-part="undo"]');
    expect(undo?.textContent).toBe("Undo: reordered Status");
    press(undo);
    expect(arrangementOf(saved(), "today", "compact").tree).toEqual(before.tree);
    expect(spoken(container)).toBe("Undone: reordered Status.");
  });
});

describe("a pane closed, the page loaded again, the pane reopened", () => {
  const rectOf = (arrangement: Arrangement, pane: string) => {
    const leaf = leafOf(arrangement.tree, pane);
    const rect = layoutTree(arrangement, WIDE).leaves.find((candidate) => candidate.leafId === leaf?.id);
    return rect === undefined ? "none" : `${rect.w}x${rect.h}`;
  };

  test("wide Today's calendar comes back to its own rectangle, not a quarter of it", () => {
    stubMedia(2000);
    stubExtents();
    const start = arrangementOf(EMPTY_TILE_SET, "today", "wide");
    const first = drawDesk();
    press(first.querySelector('section.v2-frame[data-pane="calendar"] .v2-frame-solo'));
    expect(openPanes(arrangementOf(saved(), "today", "wide").tree)).not.toContain("calendar");
    cleanup();

    // A new page, as a reload makes it: the server paints from the cookie the
    // first desk wrote (which carries no spots), then the desk reads storage.
    const cookie = cookieValue(document.cookie);
    expect(cookie).not.toBeNull();
    const painted = decodeTileCookie(cookie as string);
    expect(openPanes(arrangementOf(painted, "today", "wide").tree)).not.toContain("calendar");
    const second = drawDesk(painted);
    press(railPane(second, "calendar"));
    const back = arrangementOf(saved(), "today", "wide");
    expect(signature(back.tree)).toBe(signature(start.tree));
    expect(rectOf(back, "calendar")).toBe(rectOf(start, "calendar"));
  });
});
