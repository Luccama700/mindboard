// The stage 1 fix pass on the Mind: drops that land where the line was drawn,
// a drop on the card's own place that changes nothing, the keyboard never
// entering a closed region, every arrow said, Undo kept across a reload and
// dropped when another tab saves, mute undone after a reload, regions renamed
// and taken away, and the sample kept apart from the person's board.
//
// jsdom lays nothing out, so a card list is one column here (no grid columns
// computed) and boxes are stubbed per element. Left and right drops in a row
// are checked in the real browser (STAGE1.md), and landingOf is pinned here.
//
// EVERYTHING HERE IS INVENTED.

import { act, cleanup, fireEvent, render, within } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import type { MindScreenData, MindSet } from "@/app/lib/v2/mind/types";
import { MIND_KEY, MIND_SAMPLE_KEY, mindKeyFor } from "@/app/lib/v2/mind/store";
import { MindProvider, useMind, type MindContextValue } from "@/app/v2/_components/mind/context";
import * as copy from "@/app/v2/_components/mind/copy";
import { MIND_COPY } from "@/app/v2/_components/mind/copy";
import { MindBoardView, SHEET_GUARD_MS, landingOf } from "@/app/v2/_components/mind/mind-pane";
import { MIND_STORAGE_KEY, UNDO_SUFFIX } from "@/app/v2/_components/mind/use-mind-board";

const NOW = "2026-04-20T10:20:00Z";

const DATA: MindScreenData = {
  vaultReadAt: "2026-04-20T09:12:00Z",
  concerns: [
    { path: "Projects/Short film.md", title: "Short film", role: "projects", touchedAt: null, nextStep: null },
    { path: "Projects/Zine.md", title: "Zine", role: "projects", touchedAt: null, nextStep: null },
    { path: "People/Ada Placeholder.md", title: "Ada Placeholder", role: "people", touchedAt: null, nextStep: null },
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
      { id: "people", name: "People", role: "people", col: 1, row: 2, cols: 12, private: true, collapsed: false },
    ],
    cards: [
      { id: "a", ref: { kind: "concern", path: "Projects/Short film.md" }, region: "later", index: 0, size: 1, placedBy: "auto" },
      { id: "b", ref: { kind: "concern", path: "Projects/Zine.md" }, region: "making", index: 0, size: 1, placedBy: "auto" },
      { id: "c", ref: { kind: "concern", path: "Areas/Garden.md" }, region: "making", index: 1, size: 1, placedBy: "auto" },
      { id: "p", ref: { kind: "concern", path: "People/Ada Placeholder.md" }, region: "people", index: 0, size: 1, placedBy: "auto" },
    ],
    tray: [],
    links: {},
    muted: [],
  };
}

const data = (extra: Partial<MindScreenData> = {}): MindScreenData => ({ ...DATA, initial: board(), ...extra });

function mount(d: MindScreenData = data()) {
  const seen = { current: null as unknown as MindContextValue };
  function Probe() {
    seen.current = useMind();
    return null;
  }
  const result = render(
    createElement(MindProvider, null, createElement(Probe), createElement(MindBoardView, { data: d, now: NOW })),
  );
  return { ...result, seen };
}

const card = (container: HTMLElement, id: string) => container.querySelector(`[data-mind-card="${id}"]`) as HTMLElement;
const stored = (key = MIND_STORAGE_KEY): MindSet => JSON.parse(window.localStorage.getItem(key) ?? "null");
const undoButton = (container: HTMLElement) => container.querySelector("[data-mind-undo]") as HTMLElement;

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("a drop lands where the line was drawn", () => {
  test("on the card's own place it lands nowhere, before or after itself alike", () => {
    const set = board();
    expect(landingOf(set, { kind: "card", id: "b" }, { kind: "stay" })).toBeNull();
    // Zine is first in making: "before Garden" is where it already is.
    expect(landingOf(set, { kind: "card", id: "b" }, { kind: "card", id: "c", place: "before" })).toBeNull();
    // After Garden is a real move, to the end.
    expect(landingOf(set, { kind: "card", id: "b" }, { kind: "card", id: "c", place: "after" })).toEqual({
      kind: "place",
      region: "making",
      index: 1,
    });
  });

  test("before and after a card in another region, with the moving card left out", () => {
    const set = board();
    expect(landingOf(set, { kind: "card", id: "a" }, { kind: "card", id: "c", place: "before" })).toEqual({
      kind: "place",
      region: "making",
      index: 1,
    });
    expect(landingOf(set, { kind: "card", id: "a" }, { kind: "region", id: "making" })).toEqual({
      kind: "place",
      region: "making",
      index: 2,
    });
    expect(landingOf(set, { kind: "card", id: "a" }, { kind: "card", id: "a", place: "pile" })).toBeNull();
  });
});

describe("the keyboard stays on what is on screen", () => {
  test("the arrows skip a closed region, and every press says where the card is", () => {
    const { container, seen } = mount();
    const film = card(container, "a");
    film.focus();
    fireEvent.keyDown(film, { key: " " });
    // later holds only Short film, and after it comes only People (closed,
    // private): Right is never let into it, and that is said.
    fireEvent.keyDown(card(container, "a"), { key: "ArrowRight" });
    expect(seen.current.said?.text).toBe(MIND_COPY.edge);
    fireEvent.keyDown(card(container, "a"), { key: "ArrowLeft" });
    expect(seen.current.said?.text).toBe(copy.heldSentence("making", 3, 3));
    fireEvent.keyDown(card(container, "a"), { key: "ArrowLeft" });
    expect(seen.current.said?.text).toBe(copy.heldSentence("making", 2, 3));
    fireEvent.keyDown(card(container, "a"), { key: " " });
    expect(stored().cards.find((c) => c.id === "a")?.region).toBe("making");
  });

  test("p never piles into a closed region", () => {
    const { container, seen } = mount();
    // Garden is the last card of making; the next card in reading order is
    // Short film in later, and after it only Ada, in the closed People.
    fireEvent.keyDown(card(container, "a"), { key: "p" });
    expect(stored()).toBeNull();
    expect(seen.current.said?.text).toBe(MIND_COPY.nothingToPile);
  });
});

describe("Undo", () => {
  test("is kept across a reload of the same tab", () => {
    vi.useFakeTimers();
    const first = mount();
    fireEvent.click(within(card(first.container, "a")).getByRole("button", { name: /Card menu/ }));
    fireEvent.click(within(card(first.container, "a")).getByRole("menuitem", { name: MIND_COPY.moveTo }));
    act(() => vi.advanceTimersByTime(SHEET_GUARD_MS));
    fireEvent.click(
      within(first.container.querySelector("[role='dialog']") as HTMLElement).getByRole("button", {
        name: copy.fileLabel("making"),
      }),
    );
    expect(stored().cards.find((c) => c.id === "a")?.region).toBe("making");
    first.unmount();
    const again = mount();
    expect(undoButton(again.container).getAttribute("aria-label")).toBe(copy.undoLabel("moved Short film"));
    fireEvent.click(undoButton(again.container));
    expect(stored().cards.find((c) => c.id === "a")?.region).toBe("later");
  });

  test("is dropped when another tab saves the board, so it never wipes that change", () => {
    vi.useFakeTimers();
    const { container } = mount();
    fireEvent.click(within(card(container, "a")).getByRole("button", { name: /Card menu/ }));
    fireEvent.click(within(card(container, "a")).getByRole("menuitem", { name: MIND_COPY.moveTo }));
    act(() => vi.advanceTimersByTime(SHEET_GUARD_MS));
    fireEvent.click(
      within(container.querySelector("[role='dialog']") as HTMLElement).getByRole("button", {
        name: copy.fileLabel("making"),
      }),
    );
    // Another tab adds a region and saves.
    const other = stored();
    other.regions.push({ id: "elsewhere", name: "Other tab region", col: 1, row: 3, cols: 6, private: false, collapsed: false });
    act(() => {
      window.localStorage.setItem(MIND_KEY, JSON.stringify(other));
      window.dispatchEvent(new StorageEvent("storage", { key: MIND_KEY }));
    });
    expect(undoButton(container).getAttribute("aria-label")).toBe(MIND_COPY.nothingToUndo);
    fireEvent.click(undoButton(container));
    expect(stored().regions.some((r) => r.name === "Other tab region")).toBe(true);
    expect(window.sessionStorage.getItem(MIND_KEY + UNDO_SUFFIX)).toBeNull();
  });
});

describe("mute, regions", () => {
  test("a muted concern is listed and can be unmuted after a reload", () => {
    const first = mount();
    fireEvent.click(within(card(first.container, "b")).getByRole("button", { name: /Card menu/ }));
    fireEvent.click(within(card(first.container, "b")).getByRole("menuitem", { name: MIND_COPY.mute }));
    expect(stored().muted).toEqual(["Projects/Zine.md"]);
    first.unmount();
    window.sessionStorage.clear(); // a new tab: no Undo at all
    const again = mount();
    const muted = again.container.querySelector("[data-mind-muted]") as HTMLElement;
    expect(muted.textContent).toContain("Zine");
    fireEvent.click(within(muted).getByRole("button", { name: MIND_COPY.unmute }));
    expect(stored().muted).toEqual([]);
    expect(again.container.querySelector("[data-mind-muted]")).toBeNull();
  });

  test("a region can be renamed and taken away; its cards go to loose", () => {
    const { container } = mount();
    const menu = () => container.querySelector('[data-mind-region-menu="later"]') as HTMLElement;
    fireEvent.click(menu());
    fireEvent.click(within(container).getByRole("menuitem", { name: MIND_COPY.rename }));
    const field = container.querySelector('input[aria-label="Name the region"]') as HTMLInputElement;
    fireEvent.change(field, { target: { value: "someday" } });
    fireEvent.submit(field.closest("form") as HTMLFormElement);
    expect(stored().regions.find((r) => r.id === "later")?.name).toBe("someday");
    fireEvent.click(menu());
    fireEvent.click(within(container).getByRole("menuitem", { name: MIND_COPY.removeRegion }));
    expect(stored().regions.some((r) => r.id === "later")).toBe(false);
    expect(stored().cards.find((c) => c.id === "a")?.region).toBe("loose");
  });
});

describe("the sample is kept apart", () => {
  test("its board is saved under its own key, never the person's", () => {
    expect(mindKeyFor({ sample: true })).toBe(MIND_SAMPLE_KEY);
    expect(mindKeyFor({})).toBe(MIND_KEY);
    const { container } = mount(data({ sample: true }));
    fireEvent.click(within(card(container, "b")).getByRole("button", { name: /Card menu/ }));
    fireEvent.click(within(card(container, "b")).getByRole("menuitem", { name: MIND_COPY.mute }));
    expect(window.localStorage.getItem(MIND_KEY)).toBeNull();
    expect(stored(MIND_SAMPLE_KEY).muted).toEqual(["Projects/Zine.md"]);
  });
});
