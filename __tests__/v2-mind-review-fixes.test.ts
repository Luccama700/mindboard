// Lane D: three faults a review found, each pinned so it stays fixed.
// 1. "Move up/down" (shiftRegion) must trade exactly two places in reading
//    order, whatever the widths, and move nothing else out of order.
// 2. A first board holds at most MIND_CARD_CAP cards; the rest wait in the tray.
// 3. Removing a card whose idea was never written to the vault keeps the words.

import { describe, expect, test } from "vitest";

import { sampleMind } from "@/app/lib/v2/fixtures/sample-mind";
import { firstBoard, reconcile } from "@/app/lib/v2/mind/arrange";
import {
  LOOSE,
  MIND_CARD_CAP,
  compareRegions,
  readMind,
  refKey,
  serializeMindSet,
  settle,
} from "@/app/lib/v2/mind/parse";
import { pileCard, placeFromTray, removeCard, shiftRegion } from "@/app/lib/v2/mind/store";
import type { MindConcern, MindScreenData, MindSet, Region, RegionCols } from "@/app/lib/v2/mind/types";

import { deepFreeze, seeded, smallBoard } from "./v2-mind-helpers";

const order = (set: MindSet) => [...set.regions].sort(compareRegions).map((region) => region.id);

function overlapping(set: MindSet): string[] {
  const out: string[] = [];
  set.regions.forEach((a, i) =>
    set.regions.slice(i + 1).forEach((b) => {
      if (a.row === b.row && a.col < b.col + b.cols && b.col < a.col + a.cols) out.push(`${a.id}/${b.id}`);
    }),
  );
  return out;
}

function swapped(ids: string[], at: number, by: -1 | 1): string[] {
  const out = [...ids];
  [out[at], out[at + by]] = [out[at + by], out[at]];
  return out;
}

/** Every region, both ways: the right order, no overlap, settled, an event only with a change. */
function checkEveryShift(start: MindSet) {
  const before = deepFreeze(start);
  const ids = order(before);
  ids.forEach((id, at) => {
    for (const by of [-1, 1] as const) {
      const change = shiftRegion(before, id, by);
      const label = `${id} ${by > 0 ? "down" : "up"}`;
      if (at + by < 0 || at + by >= ids.length) {
        expect(change.refused, label).toBe("same");
        expect(change.event, label).toBeNull();
        expect(change.set, label).toBe(before);
        continue;
      }
      expect(order(change.set), label).toEqual(swapped(ids, at, by));
      expect(overlapping(change.set), label).toEqual([]);
      expect(settle(change.set), label).toBe(change.set);
      expect(change.event, label).toEqual({ kind: "region-move", region: id });
      for (const region of change.set.regions) {
        expect(region.cols, label).toBe(before.regions.find((other) => other.id === region.id)?.cols);
      }
    }
  });
}

describe("shiftRegion trades places in reading order", () => {
  test("on the sample board, every region both ways", () => {
    checkEveryShift(sampleMind().initial as MindSet);
  });

  test("on a first board from the sample, every region both ways", () => {
    checkEveryShift(firstBoard(sampleMind()));
  });

  test("the cases the review found, by name", () => {
    const sample = deepFreeze(sampleMind().initial as MindSet);
    expect(order(shiftRegion(sample, "learning", 1).set)).toEqual(["making", "home", "learning", "people", "loose"]);
    expect(order(shiftRegion(sample, "home", -1).set)).toEqual(["making", "home", "learning", "people", "loose"]);
    expect(order(shiftRegion(sample, "people", 1).set)).toEqual(["making", "learning", "home", "loose", "people"]);
    expect(order(shiftRegion(sample, "loose", -1).set)).toEqual(["making", "learning", "home", "loose", "people"]);
  });

  test("two regions of different widths on one row trade sides and stay on the row", () => {
    const set = deepFreeze(
      settle({
        ...smallBoard(),
        regions: [
          { id: "a", name: "a", private: false, col: 1, row: 1, cols: 4, collapsed: false },
          { id: "b", name: "b", private: false, col: 5, row: 1, cols: 8, collapsed: false },
          { id: LOOSE, name: "loose", private: false, col: 1, row: 2, cols: 12, collapsed: false },
        ],
        cards: [],
        tray: [],
      }),
    );
    const change = shiftRegion(set, "a", 1);
    expect(order(change.set)).toEqual(["b", "a", LOOSE]);
    const place = (id: string) => change.set.regions.find((region) => region.id === id);
    expect(place("b")).toMatchObject({ row: 1, col: 1, cols: 8 });
    expect(place("a")).toMatchObject({ row: 1, col: 9, cols: 4 });
    expect(place(LOOSE)).toMatchObject({ row: 2, col: 1 });
    expect(change.event).toEqual({ kind: "region-move", region: "a" });
  });

  test("two of a shape trade cells and nothing else moves", () => {
    const set = deepFreeze(smallBoard());
    const change = shiftRegion(set, "making", 1);
    expect(order(change.set)).toEqual(["people", "making", LOOSE]);
    // making (8) and people (4) differ, so this one is laid out again; loose stays.
    expect(change.set.regions.find((region) => region.id === LOOSE)).toMatchObject({ row: 2, col: 1 });
    const wide = deepFreeze(
      settle({
        ...smallBoard(),
        regions: [
          { id: "x", name: "x", private: false, col: 1, row: 1, cols: 12, collapsed: false },
          { id: "y", name: "y", private: false, col: 1, row: 2, cols: 12, collapsed: false },
          { id: LOOSE, name: "loose", private: false, col: 1, row: 3, cols: 12, collapsed: false },
        ],
        cards: [],
        tray: [],
      }),
    );
    const traded = shiftRegion(wide, "x", 1).set;
    expect(traded.regions.map((region) => [region.id, region.row])).toEqual([
      ["x", 2],
      ["y", 1],
      [LOOSE, 3],
    ]);
  });

  test("pressing it again and again never makes the board taller and taller", () => {
    const start = sampleMind().initial as MindSet;
    // The three presses that used to leave row 1 empty and loose on row 5.
    let set = start;
    for (const by of [1, -1, -1] as const) set = shiftRegion(set, "learning", by).set;
    expect(order(set)).toEqual(["learning", "making", "home", "people", "loose"]);
    expect(set.regions.some((region) => region.row === 1)).toBe(true);

    for (let seed = 1; seed <= 20; seed += 1) {
      const random = seeded(seed);
      set = start;
      for (let step = 0; step < 200; step += 1) {
        const ids = order(set);
        const id = ids[Math.floor(random() * ids.length)];
        const by = random() < 0.5 ? -1 : 1;
        const change = shiftRegion(set, id, by);
        const at = ids.indexOf(id);
        if (at + by >= 0 && at + by < ids.length) expect(order(change.set)).toEqual(swapped(ids, at, by));
        set = change.set;
        expect(overlapping(set)).toEqual([]);
        const rows = new Set(set.regions.map((region) => region.row));
        const last = Math.max(...rows);
        expect(last, `seed ${seed} step ${step}`).toBeLessThanOrEqual(set.regions.length);
        for (let row = 1; row <= last; row += 1) expect(rows.has(row), `seed ${seed} step ${step} row ${row}`).toBe(true);
      }
    }
  });

  test("fuzz: random settled layouts, every region both ways", () => {
    const widths: RegionCols[] = [3, 4, 6, 8, 12];
    for (let seed = 1; seed <= 150; seed += 1) {
      const random = seeded(seed);
      const count = 2 + Math.floor(random() * 7);
      const regions: Region[] = [];
      for (let n = 0; n < count; n += 1) {
        const cols = widths[Math.floor(random() * widths.length)];
        regions.push({
          id: n === 0 ? LOOSE : `r${n}`,
          name: `r${n}`,
          private: false,
          col: 1 + Math.floor(random() * (13 - cols)),
          row: 1 + Math.floor(random() * 4),
          cols,
          collapsed: false,
        });
      }
      const set = settle({ ...smallBoard(), regions, cards: [], tray: [] });
      expect(overlapping(set), `seed ${seed}`).toEqual([]);
      checkEveryShift(set);
    }
  });
});

describe("a first board holds at most MIND_CARD_CAP cards", () => {
  const roles = ["projects", "topics", "areas", "people"] as const;
  function big(count: number): MindScreenData {
    const data = sampleMind();
    const concerns: MindConcern[] = Array.from({ length: count }, (_, n) => ({
      path: `Invented/${roles[n % 4]}/c${n}.md`,
      title: `c${n}`,
      role: roles[n % 4],
      // Newer as n grows; every tenth has no date.
      touchedAt: n % 10 === 0 ? null : new Date(Date.UTC(2026, 0, 1) + n * 60_000).toISOString(),
      nextStep: null,
    }));
    return { ...data, concerns, initial: null };
  }

  test("400 concerns: 150 on the board, the rest in the tray, each thing once", () => {
    const data = big(400);
    const board = firstBoard(data);
    expect(board.cards.length).toBeLessThanOrEqual(MIND_CARD_CAP);
    expect(board.cards.length).toBe(MIND_CARD_CAP);
    const keys = [...board.cards.map((card) => refKey(card.ref)), ...board.tray.map(refKey)];
    expect(new Set(keys).size).toBe(keys.length);
    for (const concern of data.concerns) expect(keys).toContain(refKey({ kind: "concern", path: concern.path }));
    for (const idea of data.ideas) expect(board.tray.some((ref) => ref.kind === "idea" && ref.path === idea.path)).toBe(true);
    // The newest touched get the places, across roles.
    const newest = [...data.concerns]
      .filter((concern) => concern.touchedAt !== null)
      .sort((a, b) => (a.touchedAt as string) < (b.touchedAt as string) ? 1 : -1)
      .slice(0, MIND_CARD_CAP);
    for (const concern of newest) expect(board.cards.some((card) => card.id === `concern:${concern.path}`)).toBe(true);
    for (const role of roles) expect(board.cards.some((card) => card.region === role)).toBe(true);
  });

  test("it is already up to date and survives a reload", () => {
    const data = big(400);
    const board = firstBoard(data);
    expect(reconcile(board, data)).toBe(board);
    const read = readMind(serializeMindSet(board));
    expect(read.kind).toBe("board");
    if (read.kind === "board") expect(serializeMindSet(read.set)).toBe(serializeMindSet(board));
  });

  test("groups wait in the tray when the concerns fill the board", () => {
    const data = big(400);
    const board = firstBoard(data);
    const merged = new Set(Object.values(board.links));
    for (const group of data.groups) {
      if (merged.has(group.id)) continue;
      expect(board.tray.some((ref) => ref.kind === "group" && ref.id === group.id)).toBe(true);
    }
  });

  test("a small vault is laid out exactly as before", () => {
    const board = firstBoard(sampleMind());
    expect(board.cards.length).toBeLessThan(MIND_CARD_CAP);
    expect(board.tray.every((ref) => ref.kind === "idea")).toBe(true);
  });
});

describe("removing a card never loses an idea only the board holds", () => {
  test("the words go back to the tray, survive a reload and reconcile, and can be placed again", () => {
    const before = deepFreeze(smallBoard());
    const change = removeCard(before, "idea:i1");
    expect(change.event).toEqual({ kind: "remove", card: "idea:i1", region: LOOSE });
    expect(change.set.cards.some((card) => card.id === "idea:i1")).toBe(false);
    expect(change.set.tray.at(-1)).toEqual({ kind: "idea", id: "i1", text: "an idea, only here", path: null });

    const read = readMind(serializeMindSet(change.set));
    expect(read.kind).toBe("board");
    if (read.kind !== "board") return;
    const after = reconcile(read.set, sampleMind());
    expect(after.tray.some((ref) => ref.kind === "idea" && ref.text === "an idea, only here")).toBe(true);

    const placed = placeFromTray(after, refKey({ kind: "idea", id: "i1", text: "", path: null }), "making", 0);
    expect(placed.event?.kind).toBe("place");
    expect(placed.set.cards.some((card) => card.id === "idea:i1")).toBe(true);
  });

  test("also when the idea is the bottom of a pile", () => {
    const piled = pileCard(deepFreeze(smallBoard()), "concern:P/A.md", "idea:i1").set;
    const change = removeCard(piled, "idea:i1");
    expect(change.set.tray.some((ref) => ref.kind === "idea" && ref.id === "i1")).toBe(true);
    const rest = change.set.cards.find((card) => card.id === "concern:P/A.md");
    expect(rest?.pile).toBeUndefined();
    expect(rest?.region).toBe(LOOSE);
  });

  test("a concern still leaves the tray alone (reconcile offers it again)", () => {
    const before = deepFreeze(smallBoard());
    const change = removeCard(before, "concern:P/A.md");
    expect(change.set.tray).toEqual(before.tray);
  });
});
