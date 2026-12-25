// Lane D: what the system does by itself. It lays out a first board, puts new
// things in the tray and reflows its own cards, and never moves one the person
// placed.

import { describe, expect, test } from "vitest";

import { sampleMind } from "@/app/lib/v2/fixtures/sample-mind";
import {
  boardFor,
  firstBoard,
  outline,
  placeRegions,
  readingOrder,
  reconcile,
  reflowRegion,
  regionsInOrder,
} from "@/app/lib/v2/mind/arrange";
import { linkOf } from "@/app/lib/v2/mind/links";
import { LOOSE, refKey, settle } from "@/app/lib/v2/mind/parse";
import { fileCard, moveCard, pileCard } from "@/app/lib/v2/mind/store";
import type { Card, MindScreenData, MindSet } from "@/app/lib/v2/mind/types";

import { deepFreeze, seeded, smallBoard } from "./v2-mind-helpers";

function data(extra: Partial<MindScreenData> = {}): MindScreenData {
  return {
    vaultReadAt: "2026-04-15T09:00:00-07:00",
    concerns: [
      { path: "P/A.md", title: "A", role: "projects", touchedAt: "2026-04-14T09:00:00-07:00", nextStep: null },
      { path: "P/B.md", title: "B", role: "projects", touchedAt: "2026-04-15T09:00:00-07:00", nextStep: null },
      { path: "P/C.md", title: "C", role: "projects", touchedAt: null, nextStep: null },
      { path: "People/D.md", title: "D", role: "people", touchedAt: "2026-04-10T09:00:00-07:00", nextStep: null },
      { path: "P/E.md", title: "E", role: "projects", touchedAt: "2026-04-01T09:00:00-07:00", nextStep: null },
    ],
    groups: [{ id: "g1", name: "Letters", color: "#fff", openCount: 1, nextTask: null, calendarId: null }],
    ideas: [],
    initial: null,
    ...extra,
  };
}

const where = (set: MindSet) =>
  new Map(set.cards.map((card) => [card.id, { region: card.region, index: card.index, pile: card.pile }]));

describe("firstBoard", () => {
  test("a region per role, concerns newest touched first, every card auto", () => {
    const set = firstBoard(data());
    expect(regionsInOrder(set.regions).map((region) => region.id)).toEqual(["projects", "topics", "areas", "people", LOOSE]);
    const making = outline(set).find((section) => section.region.id === "projects");
    expect(making?.entries.map((entry) => entry.card.id)).toEqual([
      "concern:P/B.md",
      "concern:P/A.md",
      "concern:P/E.md",
      "concern:P/C.md",
    ]);
    expect(set.cards.every((card) => card.placedBy === "auto")).toBe(true);
    expect(set.regions.find((region) => region.id === "people")).toMatchObject({ private: true, collapsed: true });
    expect(settle(set)).toBe(set);
  });

  test("a group whose name matches a concern is merged into it, the rest go to loose", () => {
    const set = firstBoard(
      data({
        groups: [
          { id: "g-a", name: "a!", color: "#fff", openCount: 1, nextTask: null, calendarId: null },
          { id: "g1", name: "Letters", color: "#fff", openCount: 1, nextTask: null, calendarId: null },
        ],
      }),
    );
    expect(linkOf(set, "P/A.md")).toEqual({ state: "suggested", group: "g-a" });
    expect(set.cards.some((card) => card.id === "group:g-a")).toBe(false);
    expect(set.cards.find((card) => card.id === "group:g1")?.region).toBe(LOOSE);
  });

  test("vault ideas wait in the tray, oldest first", () => {
    const set = firstBoard(
      data({
        ideas: [
          { path: "Inbox/b.md", text: "b", capturedAt: "2026-04-15T09:00:00-07:00" },
          { path: "Inbox/a.md", text: "a", capturedAt: "2026-04-14T09:00:00-07:00" },
        ],
      }),
    );
    expect(set.tray.map((ref) => (ref.kind === "idea" ? ref.path : null))).toEqual(["Inbox/a.md", "Inbox/b.md"]);
  });
});

describe("reconcile", () => {
  test("no user card moves when a concern is added", () => {
    const random = seeded(0x51de);
    for (let round = 0; round < 60; round += 1) {
      // A board the person has worked on: some moves, files and piles.
      let set: MindSet = firstBoard(data());
      const regionIds = set.regions.map((region) => region.id);
      for (let step = 0; step < 8; step += 1) {
        const cards = set.cards;
        const card = cards[Math.floor(random() * cards.length)];
        const other = cards[Math.floor(random() * cards.length)];
        const region = regionIds[Math.floor(random() * regionIds.length)];
        const pick = random();
        set =
          pick < 0.4
            ? moveCard(set, card.id, region, Math.floor(random() * 5)).set
            : pick < 0.7
              ? fileCard(set, card.id, region).set
              : pileCard(set, card.id, other.id).set;
      }
      deepFreeze(set);
      const before = where(set);
      const added = data();
      added.concerns.push({
        path: `P/new-${round}.md`,
        title: `New ${round}`,
        role: "projects",
        touchedAt: "2026-04-16T09:00:00-07:00",
        nextStep: null,
      });
      const next = reconcile(set, added);
      for (const card of set.cards) {
        if (card.placedBy !== "user") continue;
        expect(where(next).get(card.id), card.id).toEqual(before.get(card.id));
      }
      // Nothing on the board moved at all, in fact, and the new one waits in the tray.
      expect(next.cards).toBe(set.cards);
      expect(next.tray.map(refKey)).toContain(`concern:P/new-${round}.md`);
      // And a second run changes nothing.
      expect(reconcile(next, added)).toBe(next);
    }
  });

  test("a muted concern never comes back", () => {
    const set = deepFreeze({ ...smallBoard(), muted: ["P/Z.md"] });
    const withMuted = data();
    withMuted.concerns.push({ path: "P/Z.md", title: "Z", role: "projects", touchedAt: null, nextStep: null });
    const next = reconcile(set, withMuted);
    expect(next.tray.map(refKey)).not.toContain("concern:P/Z.md");
    expect(next.cards.map((card) => card.id)).not.toContain("concern:P/Z.md");
  });

  test("a card whose thing is gone stays on the board", () => {
    const set = deepFreeze(smallBoard());
    const next = reconcile(set, data({ concerns: [] }));
    expect(next.cards).toBe(set.cards);
  });

  test("an idea already on the board is known by its vault path", () => {
    const set = deepFreeze(smallBoard());
    const ideas = [{ path: "Inbox/x.md", text: "x", capturedAt: "2026-04-15T09:00:00-07:00" }];
    const once = reconcile(set, data({ ideas }));
    expect(once.tray.filter((ref) => ref.kind === "idea")).toHaveLength(1);
    expect(reconcile(once, data({ ideas })).tray).toBe(once.tray);
  });

  test("boardFor: saved, else the source's own, else a first board", () => {
    const sample = sampleMind();
    expect(boardFor(null, data()).regions[0].id).toBe("projects");
    expect(boardFor(null, sample).regions.map((region) => region.id)).toContain("making");
    const saved = deepFreeze(smallBoard());
    expect(boardFor(saved, data()).cards).toBe(saved.cards);
  });
});

describe("reflowRegion", () => {
  test("auto cards take back their own order in the places auto cards held; user cards stay", () => {
    // making: A auto at 0, B user at 1, C auto at 2. B is newest, but it is the person's.
    const set = deepFreeze(smallBoard());
    const d = data();
    const next = reflowRegion(set, "making", d);
    const order = outline(next).find((section) => section.region.id === "making")?.entries.map((e) => e.card.id);
    // A was touched on the 14th, C never: A first, then C, around B.
    expect(order).toEqual(["concern:P/A.md", "concern:P/B.md", "concern:P/C.md"]);
    expect(next).toBe(set);
    // Swap the dates and the auto cards trade places while B keeps index 1.
    const swapped = data();
    swapped.concerns[0] = { ...swapped.concerns[0], touchedAt: null };
    swapped.concerns[2] = { ...swapped.concerns[2], touchedAt: "2026-04-15T10:00:00-07:00" };
    const again = reflowRegion(set, "making", swapped);
    const b = again.cards.find((card) => card.id === "concern:P/B.md") as Card;
    expect(b.index).toBe(1);
    expect(outline(again)[0].entries.map((e) => e.card.id)).toEqual(["concern:P/C.md", "concern:P/B.md", "concern:P/A.md"]);
  });
});

describe("reading order", () => {
  test("is the same list at 12, 8 and 1 columns", () => {
    const random = seeded(0x0de7);
    for (let round = 0; round < 50; round += 1) {
      const regions = Array.from({ length: 2 + Math.floor(random() * 6) }, (_, n) => ({
        id: `r${n}`,
        name: `r${n}`,
        private: false,
        col: 1 + Math.floor(random() * 12),
        row: 1 + Math.floor(random() * 4),
        cols: ([3, 4, 6, 8, 12] as const)[Math.floor(random() * 5)],
        collapsed: false,
      }));
      const set = settle({ version: 1, regions, cards: [], tray: [], links: {}, muted: [] });
      const orders = [12, 8, 1].map((columns) => {
        const placed = placeRegions(set.regions, columns);
        // Reading the placed grid back row by row, column by column.
        return [...placed].sort((a, b) => a.row - b.row || a.col - b.col).map((place) => place.id);
      });
      expect(orders[1]).toEqual(orders[0]);
      expect(orders[2]).toEqual(orders[0]);
      for (const columns of [12, 8, 1]) {
        const placed = placeRegions(set.regions, columns);
        for (const x of placed) {
          expect(x.col + x.cols - 1).toBeLessThanOrEqual(columns === 1 ? 1 : columns);
          for (const y of placed) {
            if (x === y || x.row !== y.row) continue;
            expect(x.col + x.cols <= y.col || y.col + y.cols <= x.col).toBe(true);
          }
        }
      }
      // At one column everything simply stacks.
      expect(placeRegions(set.regions, 1).map((place) => place.row)).toEqual(set.regions.map((_, n) => n + 1));
    }
  });

  test("cards read region by region, each pile after its bottom card", () => {
    const set = pileCard(deepFreeze(smallBoard()), "idea:i1", "concern:P/A.md").set;
    expect(readingOrder(set)).toEqual([
      "concern:P/A.md",
      "idea:i1",
      "concern:P/B.md",
      "concern:P/C.md",
      "concern:People/D.md",
      "group:g1",
    ]);
  });
});
