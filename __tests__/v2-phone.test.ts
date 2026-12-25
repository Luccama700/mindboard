// The phone: the bottom bar and what is under More, the next card, the moves
// out of the way, the keyboard, being offline, and the installed app's
// manifest. jsdom lays nothing out, so sizes are read from the stylesheet and
// the real widths are the lane's check in a real browser.

import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { createElement } from "react";

import { act, cleanup, fireEvent, render, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { sampleDesk } from "@/app/lib/v2/fixtures/sample-desk";
import {
  EMPTY_TILE_SET,
  arrangementOf,
  openPanes,
  serializeTileSet,
  setCurrent,
  setHidden,
  withArrangement,
  type PaneId,
  type TileSet,
} from "@/app/lib/v2/tiles";
import { MIND_EVENT } from "@/app/v2/_components/mind/use-mind-board";
import { DeskClient } from "@/app/v2/_desk/desk-client";
import { DESK_STORAGE_KEY } from "@/app/v2/_desk/persist";
import {
  OLD_APP,
  PHONE_OLD_PAGES,
  phoneCurrent,
  phoneDestinations,
  phoneOtherLayouts,
  phoneSpot,
} from "@/app/v2/_desk/phone/destinations";
import { keyboardInset, phonePage } from "@/app/v2/_desk/phone/fit";
import { NEXT_COPY, upNext, type CardStop } from "@/app/v2/_desk/phone/up-next";
import { MOVES_KEY, serializeMoves } from "@/app/v2/_desk/tutorial/moves";
import { resetMovesMemory } from "@/app/v2/_desk/tutorial/store";
import { ROOM_STORAGE_KEY } from "@/app/v2/_components/mind/context";

const ROOT = path.resolve(__dirname, "..");

function stubWidth(width: number) {
  const matchMedia = (query: string) => {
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

function online(is: boolean) {
  Object.defineProperty(navigator, "onLine", { value: is, configurable: true });
  act(() => {
    window.dispatchEvent(new Event(is ? "online" : "offline"));
  });
}

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  resetMovesMemory();
  stubWidth(390);
});

afterEach(() => {
  online(true);
  cleanup();
  vi.restoreAllMocks();
  window.localStorage.clear();
  window.history.replaceState(null, "", "/");
});

function draw(initial: TileSet = EMPTY_TILE_SET) {
  const { container } = render(createElement(DeskClient, { data: sampleDesk(null), initial, date: null }));
  const nav = container.querySelector(".v2-phone-nav") as HTMLElement;
  const item = (name: string) => nav.querySelector(`[data-item="${name}"]`) as HTMLElement;
  const layout = () => (container.querySelector(".v2-desk") as HTMLElement).dataset.layout;
  const front = () =>
    [...container.querySelectorAll<HTMLElement>(".v2-frame")].find((frame) =>
      frame.dataset.shown?.split(" ").includes("compact"),
    )?.dataset.pane;
  const press = (element: HTMLElement) =>
    act(() => {
      fireEvent.click(element);
    });
  return { container, nav, item, layout, front, press };
}

/** The desk with these panes on the phone's one stack of a view, the first in front. */
function panesOn(set: TileSet, layout: string, tabs: PaneId[]): TileSet {
  const was = arrangementOf(set, layout, "compact");
  return withArrangement(set, layout, "compact", { ...was, tree: { kind: "leaf", id: "l1", tabs, active: tabs[0] } });
}

describe("the bottom bar", () => {
  test("is Mind, Calendar, Quests, Money and More, each a link to its own address", () => {
    const { nav } = draw();
    const row = nav.querySelector(".v2-phone-items") as HTMLElement;
    expect([...row.querySelectorAll("li")].map((li) => li.textContent)).toEqual([
      "Mind",
      "Calendar",
      "Quests",
      "Money",
      "More",
    ]);
    expect(within(row).getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual([
      "/v2/desk?layout=mind",
      "/v2/desk?layout=week",
      "/v2/desk?layout=quests",
      "/v2/desk?layout=money",
    ]);
  });

  test("a press opens the view in the browser, marks it, and Calendar puts the calendar in front", () => {
    // Week as it was left: another pane in front.
    const week = setCurrent(EMPTY_TILE_SET, "week");
    const { item, layout, front, press, container } = draw(week);
    press(container.querySelector('.v2-desk-bar [data-tab="past-due"]') as HTMLElement);
    expect(front()).toBe("past-due");
    press(item("money"));
    expect([layout(), item("money").getAttribute("aria-current")]).toEqual(["money", "page"]);
    press(item("calendar"));
    expect([layout(), front()]).toEqual(["week", "calendar"]);
    expect(item("calendar").getAttribute("aria-current")).toBe("page");
    expect(item("money").getAttribute("aria-current")).toBeNull();
    expect(window.location.search).toBe("?layout=week");
  });

  test("the calendar comes to the front on today, not on Monday, and once more when pressed again", () => {
    const seen: Array<string | null> = [];
    Object.defineProperty(Element.prototype, "scrollIntoView", {
      value(this: Element) {
        seen.push(this.getAttribute("data-today"));
      },
      configurable: true,
      writable: true,
    });
    try {
      const { item, press } = draw();
      expect(seen).toEqual([]);
      press(item("calendar"));
      expect(seen.length).toBeGreaterThan(0);
      expect(new Set(seen)).toEqual(new Set([""]));
      const before = seen.length;
      press(item("calendar"));
      expect(seen).toHaveLength(before + 1);
    } finally {
      delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
    }
  });

  test("a view that is open with another pane in front goes back to its own first pane", () => {
    const { item, front, press, container } = draw();
    press(item("money"));
    press(container.querySelector('.v2-desk-bar [data-tab="accounts"]') as HTMLElement);
    expect(front()).toBe("accounts");
    press(item("money"));
    expect(front()).toBe("forecast");
  });

  test("with the calendar added to the Mind and in front, Mind still opens the Mind", () => {
    const both = panesOn(EMPTY_TILE_SET, "mind", ["mind", "calendar"]);
    window.localStorage.setItem(DESK_STORAGE_KEY, serializeTileSet(both));
    const drawn = draw(both);
    drawn.press(drawn.container.querySelector('.v2-desk-bar [data-tab="calendar"]') as HTMLElement);
    expect([drawn.layout(), drawn.front()]).toEqual(["mind", "calendar"]);
    expect(drawn.item("calendar").getAttribute("aria-current")).toBe("page");
    drawn.press(drawn.item("mind"));
    expect([drawn.layout(), drawn.front()]).toEqual(["mind", "mind"]);
    expect(drawn.item("mind").getAttribute("aria-current")).toBe("page");
  });

  test("a press with a modifier is the browser's own", () => {
    const { item, layout } = draw();
    act(() => {
      fireEvent.click(item("money"), { ctrlKey: true });
    });
    expect(layout()).toBe("mind");
  });

  test("a hidden view has no item, and the calendar opens where it still is", () => {
    const noMoney = setHidden(EMPTY_TILE_SET, "money", true);
    expect(phoneDestinations(noMoney).map((to) => to.item)).toEqual(["mind", "calendar", "quests"]);
    const noWeek = setHidden(EMPTY_TILE_SET, "week", true);
    expect(phoneDestinations(noWeek).find((to) => to.item === "calendar")).toMatchObject({
      layout: "today",
      pane: "calendar",
    });
    // Every spot offered is one the desk will open.
    for (const set of [EMPTY_TILE_SET, noMoney, noWeek]) {
      for (const to of phoneDestinations(set)) {
        expect(setCurrent(set, to.layout).current).toBe(to.layout);
        if (to.pane !== null) {
          expect(openPanes(arrangementOf(set, to.layout, "compact").tree)).toContain(to.pane);
        }
      }
      expect(phoneOtherLayouts(set, phoneDestinations(set)).map((meta) => meta.id)).toContain("today");
    }
  });

  test("Today is under More, which is marked while it is open", () => {
    const { nav, item, layout, press } = draw();
    press(item("more"));
    const sheet = nav.querySelector(".v2-phone-sheet") as HTMLElement;
    expect(sheet.hidden).toBe(false);
    press(within(sheet).getByRole("link", { name: "Today" }));
    expect(layout()).toBe("today");
    expect(sheet.hidden).toBe(true);
    expect(document.activeElement).toBe(item("more"));
    expect(item("more").getAttribute("aria-current")).toBe("true");
    expect(phoneCurrent(phoneDestinations(EMPTY_TILE_SET), "today", "calendar")).toBe("calendar");
  });

  test("Escape and a press outside close More", () => {
    const { nav, item, press, container } = draw();
    const sheet = nav.querySelector(".v2-phone-sheet") as HTMLElement;
    press(item("more"));
    act(() => {
      fireEvent.keyDown(within(sheet).getByRole("link", { name: "Tasks" }), { key: "Escape" });
    });
    expect(sheet.hidden).toBe(true);
    press(item("more"));
    act(() => {
      fireEvent.pointerDown(container.querySelector(".v2-desk-work") as HTMLElement);
    });
    expect(sheet.hidden).toBe(true);
  });

  test("the panes of a view can still be arranged from More, where the bar of panes hides itself", () => {
    const { nav, item, press, container } = draw();
    press(item("more"));
    press(within(nav).getByRole("button", { name: /Arrange/ }));
    const toggle = container.querySelector(".v2-desk-bar .v2-desk-arrange-toggle") as HTMLElement;
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
  });
});

describe("the old pages", () => {
  test("every one asked for is there once, the old app first, and each has a page", () => {
    const { nav, item, press } = draw();
    press(item("more"));
    const hrefs = within(nav.querySelector(".v2-phone-sheet") as HTMLElement)
      .getAllByRole("link")
      .map((link) => link.getAttribute("href") as string)
      .filter((href) => !href.startsWith("/v2/"));
    expect(hrefs[0]).toBe("/");
    for (const page of ["/tasks", "/brain", "/people", "/finance/setup", "/approvals", "/settings", "/inventory"]) {
      expect(hrefs.filter((href) => href === page), page).toHaveLength(1);
    }
    for (const page of [OLD_APP, ...PHONE_OLD_PAGES]) {
      expect(existsSync(path.join(ROOT, "app", page.href.split("?")[0], "page.tsx")), page.href).toBe(true);
    }
  });
});

const stop = (title: string, start: string, end: string, state: CardStop["state"] = "later"): CardStop => ({
  title,
  start,
  end,
  state,
  leaveBy: null,
});

describe("what is next", () => {
  test("the first thing ahead of the clock, how far and how long; what runs now is said apart", () => {
    const stops = [stop("Gym", "09:00", "10:00", "past"), stop("Zine", "10:00", "11:00", "now"), stop("Call", "15:00", "15:40")];
    expect(upNext(stops, "10:20")).toEqual({
      now: { title: "Zine", until: "11:00" },
      next: { title: "Call", at: "15:00", length: "40 min", away: "4 h 40 min", leaveBy: null },
    });
  });

  test("the clock moves on without the day being read again", () => {
    const stops = [stop("Zine", "10:00", "11:00", "now"), stop("Call", "15:00", "15:40"), stop("Dinner", "19:00", "20:00")];
    expect(upNext(stops, "11:00")).toMatchObject({ now: null, next: { title: "Call" } });
    expect(upNext(stops, "15:10")).toMatchObject({ now: { title: "Call" }, next: { title: "Dinner" } });
    expect(upNext(stops, "20:00")).toEqual({ now: null, next: null });
  });

  test("the card says when, how far off and for how long, in words", () => {
    const text = draw().container.querySelector(".v2-next-card")?.textContent;
    expect(text).toMatch(/^10:35 .+Next in 15 min, for 25 min\./);
  });

  test("a thing that ends past midnight, a finished one, and a day that is not today", () => {
    expect(upNext([stop("Film", "23:00", "00:30")], "23:30").now).toEqual({ title: "Film", until: "00:30" });
    expect(upNext([stop("Call", "15:00", "15:40", "done")], "10:00").next).toBeNull();
    expect(upNext([stop("Call", "15:00", "15:40")], null).next).toMatchObject({ title: "Call", away: null });
  });

  test("in room view the card says what the heads-up line says, never a name the line hides", () => {
    window.localStorage.setItem(ROOM_STORAGE_KEY, "1");
    const { container } = draw();
    const title = container.querySelector(".v2-next-title")?.textContent ?? "";
    expect(title).not.toBe("");
    expect(container.querySelector(".v2-guide-compact .v2-headsup-line")?.textContent).toContain(`Next: ${title} at `);
  });

  test("the card opens the day, and what waits opens Status, from the Mind that has neither", () => {
    const { container, layout, front, press, item } = draw();
    press(container.querySelector("button.v2-next-card") as HTMLElement);
    expect([layout(), front()]).toEqual(["today", "today"]);
    press(item("mind"));
    press(container.querySelector('.v2-next-rest [data-part="asks"]') as HTMLElement);
    expect([layout(), front()]).toEqual(["today", "status"]);
    expect(phoneSpot(setHidden(EMPTY_TILE_SET, "today", true), "status")).toBeNull();
  });

  test("an empty day is not called empty when a part of it could not be read", () => {
    const data = sampleDesk(null);
    data.today.input.fixed = [];
    data.today.input.candidates = [];
    const card = () =>
      render(createElement(DeskClient, { data, initial: EMPTY_TILE_SET, date: null })).container.querySelector(
        ".v2-next-title",
      )?.textContent;
    data.today.feeds = data.today.feeds.map((feed) => ({ ...feed, state: "alive" as const }));
    // Something is running on the sample, so this is the line for "after it".
    expect(card()).toBe(NEXT_COPY.nothingThen);
    cleanup();
    data.today.feeds = data.today.feeds.map((feed) => ({ ...feed, state: "failing" as const, lastGoodAt: null }));
    expect(card()).toBe(NEXT_COPY.nothingRead);
  });

  test("the row under the card is there with nothing in it, because the ? stands on it", () => {
    const data = { ...sampleDesk(null), mind: null };
    data.today = { ...data.today, openAsks: [], feeds: [] };
    const { container } = render(createElement(DeskClient, { data, initial: EMPTY_TILE_SET, date: null }));
    expect(container.querySelector(".v2-next-rest")).not.toBeNull();
  });

  test("offers nothing that saves: one button for the card and one a part", () => {
    const { container } = draw();
    expect(container.querySelector(".v2-next")?.textContent).not.toMatch(/Start|Done|Skip/);
  });
});

describe("the three moves on a phone", () => {
  const moves = (container: HTMLElement) => container.querySelector(".v2-moves");

  test("the offer goes once the board is changed without it", () => {
    const { container } = draw();
    expect(moves(container)?.getAttribute("data-step")).toBe("offer");
    act(() => {
      window.dispatchEvent(new CustomEvent(MIND_EVENT, { detail: { op: "move", via: "menu", event: null } }));
    });
    expect(moves(container)).toBeNull();
  });

  test("a run left half way does not come back on the next visit, and one started now stays", () => {
    const half = serializeMoves({ version: 1, seen: true, done: false, at: 1, hints: [] });
    window.localStorage.setItem(MOVES_KEY, half);
    expect(moves(draw().container)).toBeNull();
    cleanup();
    window.localStorage.clear();
    const { container, press } = draw();
    press(within(moves(container) as HTMLElement).getByRole("button", { name: "Show me" }));
    expect(moves(container)?.getAttribute("data-step")).toBe("file");
  });

  test("on a big screen a run is picked up where it was", () => {
    stubWidth(2000);
    window.localStorage.setItem(MOVES_KEY, serializeMoves({ version: 1, seen: true, done: false, at: 1, hints: [] }));
    expect(moves(draw().container)?.getAttribute("data-step")).toBe("pile");
  });
});

describe("without a connection", () => {
  test("says so and when it was read, keeps the views working, and holds the old pages back", () => {
    const { container, nav, item, layout, press } = draw();
    expect(container.querySelector(".v2-next-offline")).toBeNull();
    online(false);
    expect(container.querySelector(".v2-next-offline")?.textContent).toContain("10:20");
    press(item("quests"));
    expect(layout()).toBe("quests");
    press(item("more"));
    const tasks = within(nav).getByRole("link", { name: "Tasks" });
    expect(tasks.getAttribute("aria-disabled")).toBe("true");
    expect(fireEvent.click(tasks)).toBe(false);
    // Any other link that asks the server is held too: the calendar's week, say.
    press(item("calendar"));
    const week = container.querySelector('.v2-desk-work a[href*="week="]') as HTMLElement;
    expect(fireEvent.click(week)).toBe(false);
    expect(container.querySelector("[role='status']")?.textContent).toContain("No connection");
    online(true);
    expect(container.querySelector(".v2-next-offline")).toBeNull();
    expect(tasks.getAttribute("aria-disabled")).toBeNull();
  });
});

test("an installed app has no reload button, so More has one", () => {
  const reload = vi.spyOn(phonePage, "reload").mockImplementation(() => {});
  const { nav, item, press } = draw();
  press(item("more"));
  press(within(nav).getByRole("button", { name: "Read everything again" }));
  expect(reload).toHaveBeenCalledTimes(1);
});

describe("the keyboard", () => {
  const tall = { height: 844, width: 390, scale: 1 };
  test("a much shorter view of the same width is one; a browser bar, a turn or a pinch is not", () => {
    expect(keyboardInset(tall, { ...tall, height: 508 })).toBe(336);
    expect(keyboardInset(tall, { ...tall, height: 780 })).toBe(0);
    expect(keyboardInset(tall, { height: 390, width: 844, scale: 1 })).toBe(0);
    expect(keyboardInset(tall, { height: 422, width: 390, scale: 2 })).toBe(0);
  });

  test("a window that got shorter itself is not one: the desk's height followed it already", () => {
    const view = Object.assign(new EventTarget(), { ...tall, offsetTop: 0 });
    vi.stubGlobal("visualViewport", view);
    let page = 844;
    vi.spyOn(document.documentElement, "clientHeight", "get").mockImplementation(() => page);
    const { container } = draw();
    const desk = container.querySelector(".v2-desk") as HTMLElement;
    page = 508;
    Object.assign(view, { height: 508 });
    view.dispatchEvent(new Event("resize"));
    expect(desk.dataset.keyboard).toBeUndefined();
    // The page as tall as before, and less of it in sight: that is a keyboard.
    page = 844;
    view.dispatchEvent(new Event("resize"));
    expect(desk.dataset.keyboard).toBe("up");
    vi.unstubAllGlobals();
  });

  test("the desk is shortened while it is up, and put back", () => {
    const view = Object.assign(new EventTarget(), { ...tall, offsetTop: 0 });
    vi.stubGlobal("visualViewport", view);
    const { container } = draw();
    const desk = container.querySelector(".v2-desk") as HTMLElement;
    Object.assign(view, { height: 508, offsetTop: 40 });
    view.dispatchEvent(new Event("resize"));
    expect(desk.dataset.keyboard).toBe("up");
    expect(desk.style.getPropertyValue("--v2-keyboard")).toBe("336px");
    expect(desk.style.getPropertyValue("--v2-view-top")).toBe("40px");
    Object.assign(view, tall, { offsetTop: 0 });
    view.dispatchEvent(new Event("resize"));
    expect(desk.dataset.keyboard).toBeUndefined();
    expect(desk.style.getPropertyValue("--v2-keyboard")).toBe("");
    vi.unstubAllGlobals();
  });
});

describe("the stylesheet and the installed app", () => {
  const css = readFileSync(path.join(ROOT, "app/v2/_desk/phone/phone.css"), "utf8");

  test("colours are tokens only, and a field is never under 16px on a touch screen", () => {
    const rules = css.replace(/\/\*[\s\S]*?\*\//g, "");
    expect(rules).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/i);
    expect(rules).toMatch(/@media \(pointer: coarse\)[\s\S]*font-size: 16px !important/);
  });

  test("a phone on its side keeps clear of its notch, and gives the pane the room", () => {
    expect(css).toMatch(/\.v2-desk-work \{[^}]*safe-area-inset-left/);
    expect(css).toMatch(/@media \(width < 1024px\) and \(height < 480px\)/);
  });

  test("the installed app still opens the old app, and the desk is inside it", () => {
    const manifest = JSON.parse(readFileSync(path.join(ROOT, "public/manifest.webmanifest"), "utf8"));
    expect(manifest).toMatchObject({ start_url: "/", scope: "/", display: "standalone" });
    expect("/v2/desk".startsWith(manifest.scope)).toBe(true);
  });
});
