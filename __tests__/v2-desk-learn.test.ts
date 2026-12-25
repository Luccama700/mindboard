// The tutorial on a desk with somebody's own things on it (a live account),
// where there is no Short film: the offer, the practice board, the hints of
// every pane, and the empty regions that teach.
//
// WHAT MATTERS MOST HERE is what the lesson may not do: read, change or save
// anything of the person's board, or stay in the way of the desk after.
//
// Everything is invented. JSX would need a .tsx file, hence createElement.

import { act, cleanup, fireEvent, render, within } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { sampleDesk } from "@/app/lib/v2/fixtures/sample-desk";
import { MIND_KEY, MIND_PRACTICE_KEY, MIND_SAMPLE_KEY, mindKeyFor } from "@/app/lib/v2/mind/store";
import type { MindScreenData, Region } from "@/app/lib/v2/mind/types";
import { EMPTY_TILE_SET, PANES, setCurrent } from "@/app/lib/v2/tiles";
import type { DeskScreenData } from "@/app/lib/v2/view/desk-data";
import { MIND_COPY } from "@/app/v2/_components/mind/copy";
import { DeskClient } from "@/app/v2/_desk/desk-client";
import { MONEY_COPY } from "@/app/lib/v2/view/money";
import { EMPTY_COPY, HELP_COPY, HINTS, HINT_COPY, MOVES_COPY, PRACTICE_COPY } from "@/app/v2/_desk/tutorial/copy";
import { regionEmptyLine } from "@/app/v2/_desk/tutorial/empty";
import { MOVES_KEY } from "@/app/v2/_desk/tutorial/moves";
import { practiceMind } from "@/app/v2/_desk/tutorial/practice-mind";
import { closePractice } from "@/app/v2/_desk/tutorial/practice-store";
import { resetMovesMemory } from "@/app/v2/_desk/tutorial/store";

function stubMedia(width: number) {
  const matchMedia = (query: string) => {
    const min = Number(/min-width:\s*(\d+)px/.exec(query)?.[1] ?? Number.NaN);
    return { media: query, matches: width >= min, addEventListener() {}, removeEventListener() {} } as unknown as MediaQueryList;
  };
  Object.defineProperty(window, "matchMedia", { value: matchMedia, configurable: true, writable: true });
}

/** A live Mind: the person's own notes, none of them the sample's. */
const OWN: MindScreenData = {
  vaultReadAt: "2026-04-15T09:12:00Z",
  concerns: [
    { path: "Projects/Kite.md", title: "Kite", role: "projects", touchedAt: null, nextStep: null },
    { path: "Areas/Bread.md", title: "Bread", role: "areas", touchedAt: null, nextStep: null },
  ],
  groups: [],
  ideas: [],
  initial: null,
};

function draw(mind: MindScreenData | null = OWN, width = 2000, layout: string | null = null) {
  stubMedia(width);
  const data: DeskScreenData = { ...sampleDesk(null), mind };
  const initial = layout === null ? EMPTY_TILE_SET : setCurrent(EMPTY_TILE_SET, layout);
  return render(createElement(DeskClient, { data, initial, date: null }));
}

const practice = () => document.querySelector<HTMLElement>("[data-mind-practice]");
const board = () => practice() as HTMLElement;
const step = () => board().querySelector(".v2-moves")?.getAttribute("data-step");
/**
 * A button by its words, inside `root`. Not getByRole: over the whole desk that
 * works out a name for every element and takes seconds on a busy machine.
 */
function named(root: ParentNode, name: string): HTMLElement {
  const found = [...root.querySelectorAll<HTMLElement>("button")].filter(
    (el) => (el.getAttribute("aria-label") ?? el.textContent)?.trim() === name && el.closest("[inert], [hidden]") === null,
  );
  expect(found.map((el) => el.outerHTML)).toHaveLength(1);
  return found[0];
}
const button = (name: string) => named(board(), name);
const press = (name: string) => fireEvent.click(button(name));
const saved = () => JSON.parse(window.localStorage.getItem(MOVES_KEY) ?? "null");
const live = (container: HTMLElement) => container.querySelector('[role="status"]')?.textContent ?? "";
const settle = (ms = 0) => act(() => new Promise<void>((done) => setTimeout(done, ms)));

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  resetMovesMemory();
});

afterEach(() => {
  act(() => closePractice());
  cleanup();
});

function start(container: HTMLElement) {
  fireEvent.click(named(container, MOVES_COPY.showMe));
}

describe("the three moves on a desk of the person's own", () => {
  test("the offer says yours stays as it is, and Show me opens the practice board", () => {
    const { container } = draw();
    expect(container.querySelector(".v2-moves")?.textContent).toContain(MOVES_COPY.offerOwn);
    start(container);
    expect(within(board()).getByRole("dialog", { name: PRACTICE_COPY.title })).toBeTruthy();
    expect(step()).toBe("file");
    expect(document.activeElement).toBe(board().querySelector(".v2-moves"));
    expect(board().textContent).not.toContain("Kite");
    // The desk makes no second offer behind it, and says no hint.
    expect(container.querySelector(".v2-desk .v2-moves")).toBeNull();
    expect(container.querySelector(".v2-hint")).toBeNull();
  });

  test("the whole path by the keyboard, said aloud, with nothing of the person's touched", async () => {
    const { container } = draw();
    start(container);
    fireEvent.click(button(MOVES_COPY.goTo));
    expect(document.activeElement?.textContent).toBe(MIND_COPY.placeIn);
    fireEvent.click(document.activeElement as HTMLElement);
    await settle(500);
    press("File in making");
    await settle();
    expect(step()).toBe("pile");
    expect(live(container)).toContain("Moved Short film to making, 2 of 2. Move 1 done.");

    press(MOVES_COPY.goTo);
    const idea = document.activeElement as HTMLElement;
    expect(idea.textContent).toContain("bus timetable");
    fireEvent.keyDown(idea, { key: " " });
    fireEvent.keyDown(idea, { key: "Escape" });
    // Esc gave the held card back; the lesson is still there.
    expect(step()).toBe("pile");
    fireEvent.click(idea.querySelector(".v2-mind-more") as HTMLElement);
    fireEvent.click(named(idea, MIND_COPY.pileWith));
    await settle(500);
    press("Pile with Short film");
    await settle();
    expect(step()).toBe("undo");

    press(MOVES_COPY.goTo);
    expect((document.activeElement as HTMLElement).hasAttribute("data-mind-undo")).toBe(true);
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: "z" });
    await settle();
    expect(step()).toBe("closing");
    expect(board().textContent).toContain(MOVES_COPY.closingOwn);
    expect(live(container)).toContain(MOVES_COPY.closingOwn);
    press(MOVES_COPY.closeOwn);

    expect(practice()).toBeNull();
    expect(saved()).toMatchObject({ seen: true, done: true, at: null });
    expect(window.localStorage.getItem(MIND_KEY)).toBeNull();
    expect(window.localStorage.getItem(MIND_SAMPLE_KEY)).toBeNull();
    expect(window.localStorage.getItem(MIND_PRACTICE_KEY)).toBeNull();
    expect(container.querySelector(".v2-desk > [inert]")).toBeNull();
    expect(container.querySelector(".v2-moves")).toBeNull();
  });

  test("p on the idea has a next card to pile onto, as the step's second line says", async () => {
    const { container } = draw();
    start(container);
    press(MIND_COPY.placeIn);
    await settle(500);
    press("File in making");
    press(MOVES_COPY.goTo);
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: "p" });
    await settle();
    expect(step()).toBe("undo");
    expect(live(container)).toContain("with Tide tables. Move 2 done.");
  });

  test("Esc leaves, counts as done, and gives the desk back", async () => {
    const { container } = draw();
    start(container);
    expect(container.querySelector(".v2-desk-work")?.hasAttribute("inert")).toBe(true);
    expect(container.querySelector('[role="status"]')?.closest("[inert]")).toBeNull();
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: "Escape" });
    await settle();
    expect(practice()).toBeNull();
    expect(container.querySelector(".v2-desk-work")?.hasAttribute("inert")).toBe(false);
    expect(saved()).toMatchObject({ done: true, at: null });
    expect(live(container)).toContain(MOVES_COPY.skipped);
    expect(document.activeElement).not.toBe(document.body);
  });

  test("a lesson left by closing the page does not come back over the desk", () => {
    window.localStorage.setItem(MOVES_KEY, JSON.stringify({ version: 1, seen: true, done: false, at: 1, hints: [] }));
    const { container } = draw();
    expect(practice()).toBeNull();
    expect(container.querySelector(".v2-moves")).toBeNull();
    expect(container.querySelector(".v2-hint")).not.toBeNull();
  });

  test("? replays it from move one, on a fresh board, and the ? gets the focus back", () => {
    const { container } = draw();
    fireEvent.click(named(container, MOVES_COPY.notNow));
    const rail = container.querySelector(".v2-desk-rail") as HTMLElement;
    const help = named(rail, HELP_COPY.buttonName);
    fireEvent.click(help);
    fireEvent.click(named(rail, HELP_COPY.replay));
    expect(step()).toBe("file");
    press(MOVES_COPY.skip);
    expect(practice()).toBeNull();
    expect(document.activeElement).toBe(help);
  });

  test("a lesson left half done hears nothing of the person's own board", async () => {
    const left = { version: 1, seen: true, done: false, at: 1, hints: [] };
    window.localStorage.setItem(MOVES_KEY, JSON.stringify(left));
    const { container } = draw({ ...OWN, initial: null });
    const placed = container.querySelector<HTMLElement>("[data-mind-card]") as HTMLElement;
    placed.focus();
    fireEvent.keyDown(placed, { key: "p" });
    await settle();
    // The change itself was made and said, and nothing of the lesson with it.
    expect(live(container)).toMatch(/^Piled /);
    expect(live(container)).not.toContain("Move ");
    expect(saved().at).toBe(1);
  });

  test("Esc leaves after a mouse drag too, when nothing has the focus", async () => {
    const { container } = draw();
    start(container);
    (document.activeElement as HTMLElement).blur();
    expect(document.activeElement).toBe(document.body);
    fireEvent.keyDown(document.body, { key: "Escape" });
    await settle();
    expect(practice()).toBeNull();
    expect(live(container)).toContain(MOVES_COPY.skipped);
  });

  test("a finished move is said once, not once for each board", async () => {
    const { container } = draw();
    start(container);
    const heard: string[] = [];
    const region = container.querySelector('[role="status"]') as HTMLElement;
    const watch = new MutationObserver(() => heard.push(region.textContent ?? ""));
    watch.observe(region, { childList: true, subtree: true, characterData: true });
    press(MIND_COPY.placeIn);
    await settle(500);
    press("File in making");
    await settle(20);
    watch.disconnect();
    expect(heard.filter((text) => text.includes("Move 1 done."))).toHaveLength(1);
  });

  test("a desk that is left with the board open does not open it again", async () => {
    const first = draw();
    start(first.container);
    first.unmount();
    await settle();
    draw();
    expect(practice()).toBeNull();
  });

  test("move 2 never asks for a card that is not there to pile on", async () => {
    const { container } = draw();
    start(container);
    // Move 1 done another way: Zine filed in loose, Short film still in the tray.
    const zine = [...board().querySelectorAll<HTMLElement>("[data-mind-card]")].find((el) => el.textContent?.includes("Zine"));
    fireEvent.keyDown(zine as HTMLElement, { key: "m" });
    await settle(500);
    press("File in loose");
    await settle();
    expect(step()).toBe("pile");
    expect(board().querySelector(".v2-moves")?.textContent).toContain(MOVES_COPY.pileAny.wide);
    expect(board().querySelector(".v2-moves")?.textContent).not.toContain("Short film");
  });

  test("nothing on the practice board asks the network for anything", async () => {
    const asked = vi.fn(() => Promise.reject(new Error("no network here")));
    vi.stubGlobal("fetch", asked);
    try {
      const data = practiceMind();
      // What the live board's writes and its note reader are switched on by.
      expect(data.sample).toBe(true);
      expect("account" in data).toBe(false);
      const { container } = draw();
      asked.mockClear();
      start(container);
      for (const card of board().querySelectorAll<HTMLElement>("[data-mind-card]")) fireEvent.click(card);
      press(MIND_COPY.placeIn);
      await settle(500);
      press("File in making");
      await settle();
      press(MOVES_COPY.skip);
      await settle();
      expect(asked).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  test("works when the notes cannot be read at all", () => {
    const { container } = draw(null);
    start(container);
    expect(step()).toBe("file");
  });

  test("the sample desk keeps the moves on its own board", () => {
    stubMedia(2000);
    const { container } = render(createElement(DeskClient, { data: sampleDesk(null), initial: EMPTY_TILE_SET, date: null }));
    start(container);
    expect(practice()).toBeNull();
    expect(container.querySelector(".v2-moves")?.getAttribute("data-step")).toBe("file");
  });

  test("the practice board has a key of its own", () => {
    expect(mindKeyFor(practiceMind())).toBe(MIND_PRACTICE_KEY);
    expect(new Set([MIND_KEY, MIND_SAMPLE_KEY, MIND_PRACTICE_KEY]).size).toBe(3);
  });
});

describe("hints", () => {
  test("every pane has exactly one, in plain words", () => {
    expect(HINTS.map((hint) => hint.pane).sort()).toEqual(PANES.map((pane) => pane.id).sort());
    expect(new Set(HINTS.map((hint) => hint.id)).size).toBe(HINTS.length);
    for (const hint of HINTS) {
      expect(hint.text).not.toMatch(/[\u2013\u2014]/);
      expect(hint.text.length).toBeLessThanOrEqual(80);
    }
  });

  test("Got it is not answered by the next pane's line", () => {
    window.localStorage.setItem(MOVES_KEY, JSON.stringify({ version: 1, seen: true, done: true, at: null, hints: [] }));
    const { container } = draw(OWN, 2000, "money");
    const strip = container.querySelector(".v2-guide-compact") as HTMLElement;
    fireEvent.click(named(strip, HINT_COPY.dismiss));
    expect(strip.querySelector(".v2-hint")).toBeNull();
    expect(saved().hints).toHaveLength(1);
    cleanup();
    const again = draw(OWN, 2000, "money");
    expect(again.container.querySelector(".v2-guide-compact .v2-hint")).not.toBeNull();
  });
});

describe("empty panes", () => {
  test("no accounts names the page that has the form, not Finance setup", () => {
    expect(MONEY_COPY.empty.accounts).toContain("old money page");
    expect(MONEY_COPY.empty.accounts).not.toContain("Finance setup");
  });
});

describe("empty regions", () => {
  const region = (role?: Region["role"]): Region => ({
    id: "r", name: "r", role, private: false, col: 1, row: 1, cols: 12, collapsed: false,
  });

  test("say what fills them, and whether the notes were read", () => {
    expect(regionEmptyLine(region("topics"), OWN)).toContain("Topics folder");
    expect(regionEmptyLine(region("topics"), OWN)).toContain("add a note");
    expect(regionEmptyLine(region("topics"), { ...OWN, vaultReadAt: null })).toContain("have not been read yet");
    expect(regionEmptyLine(region("projects"), OWN)).toBe(EMPTY_COPY.region);
    expect(regionEmptyLine(region(), OWN)).toBe(EMPTY_COPY.region);
  });
});
