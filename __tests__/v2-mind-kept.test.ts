// What the board in this browser survives: a newer build's cards, another
// tab's save (heard, or missed by a tab asleep), and Undo in both.
//
// EVERYTHING HERE IS INVENTED. No title describes anybody.

import { act, cleanup, fireEvent, render, within } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { reconcile } from "@/app/lib/v2/mind/arrange";
import { keptCount, parseMindSet, serializeMindSet } from "@/app/lib/v2/mind/parse";
import { MIND_KEY, moveCard, muteConcern, removeRegion } from "@/app/lib/v2/mind/store";
import type { MindScreenData, MindSet } from "@/app/lib/v2/mind/types";
import { MindProvider } from "@/app/v2/_components/mind/context";
import { MIND_COPY, fileLabel, keptNote, undoLabel } from "@/app/v2/_components/mind/copy";
import { MindBoardView, SHEET_GUARD_MS } from "@/app/v2/_components/mind/mind-pane";

import { smallBoard } from "./v2-mind-helpers";

const DATA: MindScreenData = {
  vaultReadAt: "2026-04-20T09:12:00Z",
  concerns: ["A", "B", "C"].map((name) => ({
    path: `P/${name}.md`,
    title: `Thing ${name}`,
    role: "projects" as const,
    touchedAt: null,
    nextStep: null,
  })),
  groups: [],
  ideas: [],
  initial: null,
};

const WEATHER = { id: "weather:here", ref: { kind: "weather", place: "here" }, region: "making", index: 1, size: 1, placedBy: "user", glow: 3 };
const POEM = { kind: "poem", lines: ["one", "two"] };

/** The small board as a newer build of the same version could have stored it. */
function newer(): string {
  const stored = JSON.parse(serializeMindSet(smallBoard())) as { cards: unknown[]; tray: unknown[] };
  stored.cards.splice(1, 0, WEATHER);
  stored.tray.unshift(POEM);
  return JSON.stringify(stored);
}

describe("a card of a kind this build does not know", () => {
  test("is kept as it was stored through a read, any change and a save", () => {
    const set = parseMindSet(JSON.parse(newer())) as MindSet;
    expect(keptCount(set)).toBe(2);
    expect(set.cards.some((card) => card.id === WEATHER.id)).toBe(false);
    let after = moveCard(set, "concern:P/A.md", "loose", 0).set;
    after = muteConcern(after, "P/B.md").set;
    after = removeRegion(after, "making").set;
    after = reconcile(after, DATA);
    const text = serializeMindSet(after);
    const out = JSON.parse(text) as { cards: unknown[]; tray: unknown[] };
    expect(out.cards).toContainEqual(WEATHER);
    expect(out.tray).toContainEqual(POEM);
    // And a second read and save changes nothing.
    expect(serializeMindSet(parseMindSet(JSON.parse(text)) as MindSet)).toBe(text);
  });

  test("a known kind that is broken, or a thing with no kind, is still dropped", () => {
    const stored = JSON.parse(serializeMindSet(smallBoard())) as { cards: unknown[]; tray: unknown[] };
    stored.cards.push({ id: "x", ref: { kind: "task" } }, { id: "y", ref: {} }, { id: "z" }, null, "poem");
    stored.tray.push({ kind: "" }, null, 3);
    const set = parseMindSet(stored) as MindSet;
    expect(set.kept).toBeUndefined();
    expect(serializeMindSet(set)).toBe(serializeMindSet(smallBoard()));
  });
});

// ---------------------------------------------------------------- the pane

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  vi.useFakeTimers();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function mount() {
  return render(
    createElement(MindProvider, null, createElement(MindBoardView, { data: DATA, now: "2026-04-20T10:20:00Z" })),
  ).container;
}
const cardOf = (container: HTMLElement, id: string) => container.querySelector(`[data-mind-card="${id}"]`) as HTMLElement;
const undoButton = (container: HTMLElement) => container.querySelector("[data-mind-undo]") as HTMLElement;
const stored = (): MindSet => JSON.parse(window.localStorage.getItem(MIND_KEY) ?? "null");
const regionOf = (id: string) => stored().cards.find((card) => card.id === id)?.region;

function file(container: HTMLElement, id: string, region: string, meanwhile?: () => void) {
  const el = cardOf(container, id);
  fireEvent.click(within(el).getByRole("button", { name: /Card menu/ }));
  fireEvent.click(within(el).getByRole("menuitem", { name: MIND_COPY.moveTo }));
  act(() => vi.advanceTimersByTime(SHEET_GUARD_MS));
  meanwhile?.();
  fireEvent.click(
    within(container.querySelector("[role='dialog']") as HTMLElement).getByRole("button", { name: fileLabel(region) }),
  );
}

/** What another tab saves: this board with one more region, and A in loose. */
function otherTab(event: boolean) {
  let next = parseMindSet(stored() ?? JSON.parse(serializeMindSet(smallBoard()))) as MindSet;
  next = moveCard(next, "concern:P/A.md", "loose", 0).set;
  next = {
    ...next,
    regions: [...next.regions, { id: "elsewhere", name: "Elsewhere", col: 1, row: 9, cols: 6, private: false, collapsed: false }],
  };
  window.localStorage.setItem(MIND_KEY, serializeMindSet(next));
  if (event) act(() => void window.dispatchEvent(new StorageEvent("storage", { key: MIND_KEY })));
}

describe("the pane", () => {
  test("says how many it keeps, and a move here saves them back", () => {
    window.localStorage.setItem(MIND_KEY, newer());
    const container = mount();
    expect(container.querySelector("[data-mind-kept]")?.textContent).toBe(keptNote(2));
    file(container, "concern:P/A.md", "loose");
    expect((stored().cards as unknown[])).toContainEqual(WEATHER);
    fireEvent.click(undoButton(container));
    expect(regionOf("concern:P/A.md")).toBe("making");
    expect((stored().cards as unknown[])).toContainEqual(WEATHER);
  });

  test("a change made by a tab that missed the other tab's save lands on the newer board", () => {
    window.localStorage.setItem(MIND_KEY, serializeMindSet(smallBoard()));
    const container = mount();
    file(container, "concern:P/B.md", "loose");
    file(container, "concern:P/C.md", "loose", () => otherTab(false));
    expect(stored().regions.some((region) => region.id === "elsewhere")).toBe(true);
    expect(regionOf("concern:P/A.md")).toBe("loose");
    expect(regionOf("concern:P/C.md")).toBe("loose");
    // Undo goes back over this tab's last change only, never the other tab's.
    fireEvent.click(undoButton(container));
    expect(regionOf("concern:P/C.md")).toBe("making");
    expect(stored().regions.some((region) => region.id === "elsewhere")).toBe(true);
    expect(undoButton(container).getAttribute("aria-label")).toBe(MIND_COPY.nothingToUndo);
  });

  test("a redraw that brings in a missed save empties Undo before it can wipe it", () => {
    window.localStorage.setItem(MIND_KEY, serializeMindSet(smallBoard()));
    const container = mount();
    file(container, "concern:P/B.md", "loose");
    otherTab(false);
    // Opening a menu draws the board again, from what is saved by now.
    fireEvent.click(within(cardOf(container, "concern:P/C.md")).getByRole("button", { name: /Card menu/ }));
    expect(container.querySelector('[data-mind-region="elsewhere"]')).not.toBeNull();
    expect(undoButton(container).getAttribute("aria-label")).toBe(MIND_COPY.nothingToUndo);
  });

  test("Undo pressed after a missed save wipes nothing, and says why", () => {
    window.localStorage.setItem(MIND_KEY, serializeMindSet(smallBoard()));
    const container = mount();
    file(container, "concern:P/B.md", "loose");
    otherTab(false);
    const there = window.localStorage.getItem(MIND_KEY);
    expect(undoButton(container).getAttribute("aria-label")).toBe(undoLabel("moved Thing B"));
    fireEvent.click(undoButton(container));
    expect(window.localStorage.getItem(MIND_KEY)).toBe(there);
    expect(container.querySelector("[data-mind-notice]")?.textContent).toBe(MIND_COPY.undoElsewhere);
  });

  test("a tab that wakes up reads the board again", () => {
    window.localStorage.setItem(MIND_KEY, serializeMindSet(smallBoard()));
    const container = mount();
    otherTab(false);
    expect(container.querySelector('[data-mind-region="elsewhere"]')).toBeNull();
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
    expect(container.querySelector('[data-mind-region="elsewhere"]')).not.toBeNull();
  });

  test("a card the other tab muted cannot be moved from here, and that is said", () => {
    window.localStorage.setItem(MIND_KEY, serializeMindSet(smallBoard()));
    const container = mount();
    file(container, "concern:P/A.md", "loose", () =>
      window.localStorage.setItem(MIND_KEY, serializeMindSet(muteConcern(smallBoard(), "P/A.md").set)),
    );
    expect(regionOf("concern:P/A.md")).toBeUndefined();
    expect(container.querySelector("[data-mind-notice]")?.textContent).toBe(MIND_COPY.changedElsewhere);
  });
});
