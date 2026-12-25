// Lane C (stage 1a): the phone's bottom bar. At most four of the leaf's tabs
// are drawn, fewer when they are too wide, then More with the rest, then
// Arrange, all in one strip. Arrange is the strip's last item, so it is never
// drawn over a tab (the 390px bug: Today's fifth tab showed as a lone "C" under
// it), and the pane in front is never drawn as a fifth tab (that pushed Arrange
// off the screen on Today, Quests and Money).
//
// WHAT IS NOT PINNED HERE. jsdom lays nothing out, so the real widths are the
// lane's render check in a real browser. Here: the order of the DOM, the roles,
// the keys, what the stylesheet says (read with postcss), and the fitting step
// against a strip whose widths the test makes up.
//
// JSX would need a .tsx file, hence createElement, as in the other v2 tests.

import { readFileSync } from "node:fs";
import path from "node:path";
import { createElement } from "react";

import postcss, { type AtRule, type Container, type Declaration, type Rule } from "postcss";
import { act, cleanup, fireEvent, render, within } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";

import type { PaneId } from "@/app/lib/v2/tiles";
import { DESK_COPY } from "@/app/lib/v2/view/desk";
import { BAR_COPY, BAR_TABS, barSplit, DeskTabBar, nextBarFit } from "@/app/v2/_desk/desk-bar";
import { frameId, titleOf } from "@/app/v2/_desk/pane-frame";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

const TODAY: PaneId[] = ["today", "status", "past-due", "not-today", "calendar"];
const SEVEN: PaneId[] = ["today", "status", "past-due", "not-today", "calendar", "ledger", "accounts"];

function drawBar(tabs: readonly PaneId[], active: PaneId | null, onTab = vi.fn()) {
  const view = render(createElement(DeskTabBar, { tabs, active, onTab }));
  const bar = view.container.querySelector(".v2-desk-bar") as HTMLElement;
  const redraw = (nextActive: PaneId | null, nextTabs: readonly PaneId[] = tabs) =>
    view.rerender(createElement(DeskTabBar, { tabs: nextTabs, active: nextActive, onTab }));
  return { bar, onTab, redraw };
}

const drawnTabs = (bar: HTMLElement) => within(bar).queryAllByRole("tab").map((tab) => tab.dataset.tab);
const moreItems = (bar: HTMLElement) =>
  Array.from(bar.querySelectorAll<HTMLElement>("[data-more]")).map((item) => item.dataset.more);
const moreToggle = (bar: HTMLElement) => within(bar).queryByRole("button", { name: BAR_COPY.moreName });
const arrangeToggle = (bar: HTMLElement) => within(bar).getByRole("button", { name: DESK_COPY.arrangePanesName });

describe("which tabs the bar draws", () => {
  test("four or fewer: every tab, and no More", () => {
    expect(BAR_TABS).toBe(4);
    for (const tabs of [["today"], ["today", "status"], TODAY.slice(0, 4)] as PaneId[][]) {
      const { bar } = drawBar(tabs, tabs[0]);
      expect(drawnTabs(bar)).toEqual(tabs);
      expect(moreToggle(bar)).toBeNull();
      expect(moreItems(bar)).toEqual([]);
      cleanup();
    }
  });

  test("past four: the first four, then More with the rest in the leaf's order", () => {
    const { bar } = drawBar(SEVEN, "today");
    expect(drawnTabs(bar)).toEqual(SEVEN.slice(0, 4));
    expect(moreItems(bar)).toEqual(SEVEN.slice(4));
    const items = Array.from(bar.querySelectorAll<HTMLElement>("[data-more]"));
    expect(items.map((item) => item.textContent)).toEqual(SEVEN.slice(4).map(titleOf));
    // More's items are buttons, not tabs: a tablist holds only tabs.
    for (const item of items) expect(item.getAttribute("role")).toBeNull();
  });

  test("a drawn pane in front is the marked tab and the tablist's one stop; More is not marked", () => {
    const { bar } = drawBar(SEVEN, "status");
    const selected = within(bar).getByRole("tab", { selected: true });
    expect(selected.dataset.tab).toBe("status");
    expect(selected.tabIndex).toBe(0);
    expect(selected.getAttribute("aria-controls")).toBe(frameId("status"));
    expect(within(bar).getAllByRole("tab").filter((tab) => tab.tabIndex === 0)).toHaveLength(1);
    expect(moreToggle(bar)?.getAttribute("aria-current")).toBeNull();
  });

  test("the pane in front under More is never a fifth tab: More and its item carry the mark", () => {
    const { bar } = drawBar(SEVEN, "ledger");
    expect(drawnTabs(bar)).toEqual(SEVEN.slice(0, 4));
    expect(within(bar).queryByRole("tab", { selected: true })).toBeNull();
    // The tablist keeps one stop, its first tab, so Tab still reaches it.
    const stops = within(bar).getAllByRole("tab").filter((tab) => tab.tabIndex === 0);
    expect(stops.map((tab) => tab.dataset.tab)).toEqual(["today"]);
    expect(moreToggle(bar)?.getAttribute("aria-current")).toBe("true");
    expect(moreItems(bar)).toEqual(["calendar", "ledger", "accounts"]);
    const current = bar.querySelectorAll('[data-more][aria-current="true"]');
    expect(Array.from(current).map((item) => (item as HTMLElement).dataset.more)).toEqual(["ledger"]);
  });

  test("barSplit is the same split for any fit, and it never loses, repeats or adds a pane", () => {
    for (let count = 0; count <= SEVEN.length; count += 1) {
      const tabs = SEVEN.slice(0, count);
      for (const fit of [-1, 0, 1, 2, 3, 4, 5, 9]) {
        const { shown, more } = barSplit(tabs, fit);
        expect([...shown, ...more]).toEqual(tabs);
        expect(shown.length).toBe(Math.min(tabs.length, Math.max(1, Math.min(BAR_TABS, fit))));
      }
      expect(barSplit(tabs)).toEqual(barSplit(tabs, BAR_TABS));
    }
  });
});

describe("one strip, Arrange last", () => {
  test("the tabs, More and Arrange are in one scroller, in that order, and nothing follows Arrange", () => {
    const { bar } = drawBar(TODAY, "today");
    const scroll = bar.querySelector(".v2-desk-bar-scroll") as HTMLElement;
    expect(scroll).not.toBeNull();
    expect(scroll.parentElement).toBe(bar);
    expect(bar.children).toHaveLength(1);
    const parts = Array.from(scroll.children).map((child) => child.className);
    expect(parts).toEqual(["v2-desk-bar-tabs", "v2-desk-more", "v2-desk-arrange"]);
    const arrange = arrangeToggle(bar);
    expect(scroll.contains(arrange)).toBe(true);
    // Every tab comes before Arrange in the document, so none can be drawn after (under) it.
    for (const tab of within(bar).getAllByRole("tab")) {
      expect(tab.compareDocumentPosition(arrange) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
    const more = moreToggle(bar) as HTMLElement;
    expect(more.compareDocumentPosition(arrange) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  test("the tablist holds only tabs, and is named as before", () => {
    const { bar } = drawBar(SEVEN, "today");
    const list = within(bar).getByRole("tablist");
    expect(list.getAttribute("aria-label")).toBe(DESK_COPY.bar);
    for (const child of Array.from(list.children)) expect(child.getAttribute("role")).toBe("tab");
  });
});

describe("More", () => {
  test("opens and closes its list; a press on an item shows that pane and gives the focus back to More", () => {
    const { bar, onTab } = drawBar(TODAY, "today");
    const more = moreToggle(bar) as HTMLButtonElement;
    const list = document.getElementById(more.getAttribute("aria-controls") as string) as HTMLElement;
    expect(more.getAttribute("aria-expanded")).toBe("false");
    expect(list.hidden).toBe(true);
    act(() => {
      fireEvent.click(more);
    });
    expect(more.getAttribute("aria-expanded")).toBe("true");
    expect(list.hidden).toBe(false);
    act(() => {
      fireEvent.click(list.querySelector('[data-more="calendar"]') as HTMLElement);
    });
    expect(onTab).toHaveBeenCalledWith("calendar");
    expect(list.hidden).toBe(true);
    expect(document.activeElement).toBe(more);
  });

  test("Escape closes it and puts the focus on More; so does a press outside it", () => {
    const { bar } = drawBar(TODAY, "today");
    const more = moreToggle(bar) as HTMLButtonElement;
    const list = document.getElementById(more.getAttribute("aria-controls") as string) as HTMLElement;
    act(() => {
      fireEvent.click(more);
    });
    const item = list.querySelector("[data-more]") as HTMLElement;
    item.focus();
    act(() => {
      fireEvent.keyDown(item, { key: "Escape" });
    });
    expect(list.hidden).toBe(true);
    expect(document.activeElement).toBe(more);
    act(() => {
      fireEvent.click(more);
    });
    expect(list.hidden).toBe(false);
    act(() => {
      fireEvent.pointerDown(within(bar).getByRole("tab", { name: "Day" }));
    });
    expect(list.hidden).toBe(true);
  });

  test("goes when the leaf is down to four tabs, and comes back closed", () => {
    const { bar, redraw } = drawBar(TODAY, "today");
    act(() => {
      fireEvent.click(moreToggle(bar) as HTMLElement);
    });
    act(() => {
      redraw("today", TODAY.slice(0, 4));
    });
    expect(moreToggle(bar)).toBeNull();
    expect(drawnTabs(bar)).toEqual(TODAY.slice(0, 4));
    act(() => {
      redraw("today", TODAY);
    });
    const more = moreToggle(bar) as HTMLElement;
    expect(more.getAttribute("aria-expanded")).toBe("false");
    expect((document.getElementById(more.getAttribute("aria-controls") as string) as HTMLElement).hidden).toBe(true);
  });
});

describe("the keys reach every tab", () => {
  test("End from the first tab shows the last pane, under More, and the focus goes to More", () => {
    const { bar, onTab, redraw } = drawBar(TODAY, "today");
    const day = within(bar).getByRole("tab", { name: "Day" });
    day.focus();
    act(() => {
      fireEvent.keyDown(day, { key: "End" });
    });
    expect(onTab).toHaveBeenLastCalledWith("calendar");
    act(() => {
      redraw("calendar");
    });
    expect(drawnTabs(bar)).toEqual(TODAY.slice(0, 4));
    const more = moreToggle(bar) as HTMLElement;
    expect(document.activeElement).toBe(more);
    expect(more.getAttribute("aria-current")).toBe("true");
  });

  test("ArrowRight from the fourth goes under More and on through it, ArrowLeft and Home come back, and it wraps", () => {
    const { bar, onTab, redraw } = drawBar(SEVEN, "not-today");
    const fourth = within(bar).getAllByRole("tab")[3];
    expect(fourth.dataset.tab).toBe("not-today");
    fourth.focus();
    const press = (key: string, expected: PaneId) => {
      act(() => {
        fireEvent.keyDown(document.activeElement as HTMLElement, { key });
      });
      expect(onTab).toHaveBeenLastCalledWith(expected);
      act(() => {
        redraw(expected);
      });
    };
    const more = moreToggle(bar) as HTMLElement;
    press("ArrowRight", "calendar");
    expect(document.activeElement).toBe(more);
    // From More, the keys go on from the pane in front, not back to the same one.
    press("ArrowRight", "ledger");
    expect(document.activeElement).toBe(more);
    expect(drawnTabs(bar)).toEqual(SEVEN.slice(0, 4));
    press("ArrowLeft", "calendar");
    press("ArrowLeft", "not-today");
    expect((document.activeElement as HTMLElement).dataset.tab).toBe("not-today");
    press("Home", "today");
    expect((document.activeElement as HTMLElement).dataset.tab).toBe("today");
    press("ArrowLeft", "accounts");
    expect(document.activeElement).toBe(more);
    press("ArrowRight", "today");
    expect((document.activeElement as HTMLElement).dataset.tab).toBe("today");
  });

  test("the keys on More do nothing while the pane in front is a drawn tab", () => {
    const { bar, onTab } = drawBar(SEVEN, "today");
    const more = moreToggle(bar) as HTMLElement;
    more.focus();
    act(() => {
      fireEvent.keyDown(more, { key: "ArrowRight" });
    });
    expect(onTab).not.toHaveBeenCalled();
  });
});

// ------------------------------------------------- fitting the bar to its width

describe("fewer tabs when they do not fit", () => {
  test("nextBarFit takes one tab off while the strip is wider than its box, down to one", () => {
    expect(nextBarFit(4, { scrollWidth: 431, clientWidth: 370 })).toBe(3);
    expect(nextBarFit(4, { scrollWidth: 370, clientWidth: 370 })).toBe(4);
    expect(nextBarFit(2, { scrollWidth: 300, clientWidth: 370 })).toBe(2);
    expect(nextBarFit(1, { scrollWidth: 999, clientWidth: 370 })).toBe(1);
    // jsdom, or a strip not laid out yet: nothing to measure, nothing taken off.
    expect(nextBarFit(4, { scrollWidth: 0, clientWidth: 0 })).toBe(4);
  });

  /**
   * A made-up layout for the strip: each drawn tab is 16px plus 7px a letter
   * of its name, More 52px and Arrange 72px. Not Edge's widths, but the same
   * verdicts: Today's four fit 370px and Money's four do not.
   */
  function fakeStrip(box: { width: number }) {
    const width = (scroll: HTMLElement) => {
      let sum = 72;
      for (const tab of Array.from(scroll.querySelectorAll<HTMLElement>("[role=tab]"))) {
        sum += 16 + 7 * (tab.textContent ?? "").length;
      }
      if (scroll.querySelector(".v2-desk-more-toggle") !== null) sum += 52;
      return sum;
    };
    const isScroll = (el: Element) => el.classList.contains("v2-desk-bar-scroll");
    const scrollWidth = Object.getOwnPropertyDescriptor(Element.prototype, "scrollWidth");
    const clientWidth = Object.getOwnPropertyDescriptor(Element.prototype, "clientWidth");
    vi.spyOn(Element.prototype, "scrollWidth", "get").mockImplementation(function (this: Element) {
      return isScroll(this) ? Math.max(width(this as HTMLElement), box.width) : (scrollWidth?.get?.call(this) ?? 0);
    });
    vi.spyOn(Element.prototype, "clientWidth", "get").mockImplementation(function (this: Element) {
      return isScroll(this) ? box.width : (clientWidth?.get?.call(this) ?? 0);
    });
  }

  const MONEY: PaneId[] = ["forecast", "accounts", "coming-up", "hours", "ledger"];

  test("Money's four wide names do not fit 370px: the bar draws fewer and More holds the rest", () => {
    fakeStrip({ width: 370 });
    const { bar } = drawBar(MONEY, "forecast");
    // Four: 72 + 72 + 79 + 51, More 52, Arrange 72 = 398. Three: 347.
    expect(drawnTabs(bar)).toEqual(["forecast", "accounts", "coming-up"]);
    expect(moreItems(bar)).toEqual(["hours", "ledger"]);
    const scroll = bar.querySelector(".v2-desk-bar-scroll") as HTMLElement;
    expect(scroll.scrollWidth).toBeLessThanOrEqual(scroll.clientWidth);
  });

  test("Today's four fit, and are all drawn", () => {
    fakeStrip({ width: 370 });
    const { bar } = drawBar(TODAY, "today");
    expect(drawnTabs(bar)).toEqual(TODAY.slice(0, 4));
  });

  test("a new leaf, or a wider box, starts again from four", () => {
    const box = { width: 370 };
    fakeStrip(box);
    let report: (() => void) | null = null;
    class Observer {
      constructor(callback: () => void) {
        report = callback;
      }
      observe() {}
      disconnect() {}
    }
    vi.stubGlobal("ResizeObserver", Observer);
    const { bar, redraw } = drawBar(MONEY, "forecast");
    expect(drawnTabs(bar)).toHaveLength(3);
    act(() => {
      redraw("today", TODAY);
    });
    expect(drawnTabs(bar)).toEqual(TODAY.slice(0, 4));
    act(() => {
      redraw("forecast", MONEY);
    });
    expect(drawnTabs(bar)).toHaveLength(3);
    box.width = 600;
    act(() => {
      report?.();
    });
    expect(drawnTabs(bar)).toEqual(MONEY.slice(0, 4));
    box.width = 370;
    act(() => {
      report?.();
    });
    expect(drawnTabs(bar)).toHaveLength(3);
  });
});

// ------------------------------------------------------------ the stylesheet

const ROOT = path.resolve(__dirname, "..");
const SHEET = postcss.parse(readFileSync(path.join(ROOT, "app/v2/desk.css"), "utf8"), { from: "app/v2/desk.css" });

/** The declarations of the first top-level rule with this selector. */
function decls(selector: string, parent: Container = SHEET): Record<string, string> {
  const rule = (parent.nodes ?? []).find(
    (node): node is Rule => node.type === "rule" && (node as Rule).selectors.includes(selector),
  );
  if (rule === undefined) throw new Error(`no rule ${selector}`);
  const out: Record<string, string> = {};
  rule.walkDecls((decl: Declaration) => {
    out[decl.prop] = decl.value;
  });
  return out;
}

/** Every top-level rule's declarations for a selector, wherever it is repeated. */
function everyDecl(selector: string): Record<string, string>[] {
  const found: Record<string, string>[] = [];
  SHEET.walkRules((rule) => {
    if (!rule.selectors.includes(selector)) return;
    const out: Record<string, string> = {};
    rule.walkDecls((decl: Declaration) => {
      out[decl.prop] = decl.value;
    });
    found.push(out);
  });
  return found;
}

describe("the stylesheet", () => {
  test("the strip scrolls, the tablist does not, and Arrange is no longer pinned", () => {
    expect(decls("[data-v2-root] .v2-desk-bar-scroll")["overflow-x"]).toBe("auto");
    expect(decls("[data-v2-root] .v2-desk-bar-tabs")["overflow-x"]).toBeUndefined();
    expect(decls("[data-v2-root] .v2-desk-arrange").flex).toBe("none");
  });

  test("the lists of More and Arrange are placed against the bar, so the strip's overflow never cuts them", () => {
    expect(decls("[data-v2-root] .v2-desk-bar").position).toBe("relative");
    for (const sheet of ["[data-v2-root] .v2-desk-more-sheet", "[data-v2-root] .v2-desk-arrange-sheet"]) {
      expect(decls(sheet).position, sheet).toBe("absolute");
    }
    // Nothing between the bar and a list is positioned: it would become the
    // list's containing block, inside the scroller, and the list would be cut.
    for (const between of [
      "[data-v2-root] .v2-desk-bar-scroll",
      "[data-v2-root] .v2-desk-more",
      "[data-v2-root] .v2-desk-arrange",
    ]) {
      for (const found of everyDecl(between)) expect(found.position, between).toBeUndefined();
    }
  });

  test("More wears the front tab's accent mark while the pane in front is one of its own", () => {
    const mark = decls('[data-v2-root] .v2-desk-more-toggle[aria-current="true"]::before');
    expect(mark.content).toBe('""');
    expect(mark.background).toBe("var(--v2-accent)");
    expect(decls("[data-v2-root] .v2-desk-more-toggle").position).toBe("relative");
  });

  test("More and its items are a finger's size", () => {
    const toggle = decls("[data-v2-root] .v2-desk-more-toggle");
    expect(toggle["min-width"]).toBe("44px");
    expect(toggle["min-height"]).toBe("52px");
    expect(decls("[data-v2-root] .v2-desk-more-sheet button")["min-height"]).toBe("44px");
  });

  test("the frame's header controls are 44px where the main pointer is coarse, not only where there is no hover", () => {
    const media = (SHEET.nodes ?? []).filter(
      (node): node is AtRule => node.type === "atrule" && (node as AtRule).name === "media",
    );
    const touch = media.find((node) => node.params.includes("(pointer: coarse) and (min-width: 1024px)"));
    expect(touch).toBeDefined();
    for (const selector of [
      "[data-v2-root] .v2-frame-menu-button",
      "[data-v2-root] .v2-frame-close",
      "[data-v2-root] .v2-frame-max",
    ]) {
      expect(decls(selector, touch as AtRule), selector).toMatchObject({ width: "44px", height: "44px" });
    }
    const always = media.find((node) => node.params === "(hover: none), (pointer: coarse)");
    expect(decls("[data-v2-root] .v2-frame-max", always as AtRule).opacity).toBe("1");
  });
});
