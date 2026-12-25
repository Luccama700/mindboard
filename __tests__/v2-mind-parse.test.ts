// Lane D: reading the stored board. Tolerant of everything, and it never loses
// a card, an idea's words or a board of another version.

import { describe, expect, test } from "vitest";

import { sampleMind } from "@/app/lib/v2/fixtures/sample-mind";
import {
  EMPTY_MIND,
  LOOSE,
  parseMindSet,
  readMind,
  refKey,
  serializeMindSet,
  settle,
} from "@/app/lib/v2/mind/parse";
import type { MindSet } from "@/app/lib/v2/mind/types";

import { deepFreeze, seeded, smallBoard } from "./v2-mind-helpers";

const sampleBoard = () => sampleMind().initial as MindSet;

describe("parseMindSet", () => {
  test("reads a settled board back exactly", () => {
    for (const board of [smallBoard(), sampleBoard()]) {
      const settled = settle(deepFreeze(board));
      expect(settled).toBe(board);
      expect(parseMindSet(JSON.parse(serializeMindSet(board)))).toEqual(board);
    }
  });

  test("drops keys it does not know, everywhere", () => {
    const board = JSON.parse(serializeMindSet(smallBoard())) as Record<string, unknown>;
    board.extra = 1;
    (board.regions as Record<string, unknown>[])[0].colour = "red";
    (board.cards as Record<string, unknown>[])[0].x = 40;
    ((board.cards as Record<string, unknown>[])[0].ref as Record<string, unknown>).title = "copied";
    const read = parseMindSet(board) as MindSet;
    expect(serializeMindSet(read)).toBe(serializeMindSet(smallBoard()));
    expect(JSON.parse(serializeMindSet(read))).not.toHaveProperty("extra");
  });

  test("files a card whose region is gone in loose, idea words and all", () => {
    const board = smallBoard();
    board.regions = board.regions.filter((region) => region.id !== "making");
    board.cards = board.cards.map((card) =>
      card.ref.kind === "idea" ? { ...card, region: "making", index: 9 } : card,
    );
    const read = parseMindSet(JSON.parse(JSON.stringify(board))) as MindSet;
    expect(read.cards).toHaveLength(6);
    const idea = read.cards.find((card) => card.ref.kind === "idea");
    expect(idea?.region).toBe(LOOSE);
    expect(idea?.ref).toEqual({ kind: "idea", id: "i1", text: "an idea, only here", path: null });
    for (const card of read.cards) expect(read.regions.map((r) => r.id)).toContain(card.region);
  });

  test("always has a loose region", () => {
    const read = parseMindSet({ version: 1, regions: [{ id: "a", name: "a", col: 1, row: 4, cols: 6 }] }) as MindSet;
    const loose = read.regions.find((region) => region.id === LOOSE);
    expect(loose).toMatchObject({ row: 5, cols: 12 });
  });

  test("mends piles: chains flatten, cycles and dead ends are undone", () => {
    const board = smallBoard();
    const [a, b, c] = board.cards;
    board.cards[1] = { ...b, pile: a.id };
    board.cards[2] = { ...c, pile: b.id }; // a chain: C on B on A
    board.cards[3] = { ...board.cards[3], pile: "nothing" };
    board.cards[4] = { ...board.cards[4], pile: board.cards[5].id };
    board.cards[5] = { ...board.cards[5], pile: board.cards[4].id }; // a cycle
    const read = parseMindSet(JSON.parse(JSON.stringify(board))) as MindSet;
    const byId = new Map(read.cards.map((card) => [card.id, card]));
    expect(byId.get(c.id)?.pile).toBe(a.id);
    expect(byId.get(b.id)?.pile).toBe(a.id);
    expect(byId.get("concern:People/D.md")?.pile).toBeUndefined();
    expect(byId.get("idea:i1")?.pile).toBeUndefined();
    expect(byId.get("group:g1")?.pile).toBeUndefined();
    // Nothing was dropped.
    expect(read.cards).toHaveLength(6);
  });

  test("a piled card lives in its pile's region", () => {
    const board = smallBoard();
    board.cards[4] = { ...board.cards[4], pile: board.cards[0].id };
    const read = parseMindSet(JSON.parse(JSON.stringify(board))) as MindSet;
    expect(read.cards.find((card) => card.id === "idea:i1")?.region).toBe("making");
  });

  test("one card per thing, and the tray never holds what is on the board", () => {
    const board = smallBoard();
    board.cards.push({ ...board.cards[0], id: "another id" });
    board.tray.push({ kind: "concern", path: "P/A.md" }, { kind: "concern", path: "P/E.md" });
    const read = parseMindSet(JSON.parse(JSON.stringify(board))) as MindSet;
    expect(read.cards.filter((card) => refKey(card.ref) === "concern:P/A.md")).toHaveLength(1);
    expect(read.tray).toEqual([{ kind: "concern", path: "P/E.md" }]);
  });

  test("a card that does not say who placed it is the person's", () => {
    const board = JSON.parse(serializeMindSet(smallBoard())) as { cards: Record<string, unknown>[] };
    delete board.cards[0].placedBy;
    const read = parseMindSet(board) as MindSet;
    expect(read.cards[0].placedBy).toBe("user");
  });

  test("regions are kept on the grid and never overlap", () => {
    const read = parseMindSet({
      version: 1,
      regions: [
        { id: "a", name: "a", col: 11, row: 1, cols: 6 },
        { id: "b", name: "b", col: 1, row: 1, cols: 12 },
        { id: "c", name: "c", col: 0, row: -3, cols: 5 },
      ],
    }) as MindSet;
    const a = read.regions.find((region) => region.id === "a");
    expect(a?.col).toBe(7);
    expect(read.regions.find((region) => region.id === "c")?.cols).toBe(6);
    for (const x of read.regions) {
      expect(x.col + x.cols - 1).toBeLessThanOrEqual(12);
      for (const y of read.regions) {
        if (x === y || x.row !== y.row) continue;
        expect(x.col + x.cols <= y.col || y.col + y.cols <= x.col).toBe(true);
      }
    }
  });

  test("a people region is private and closed unless it says otherwise", () => {
    const read = parseMindSet({ version: 1, regions: [{ id: "p", name: "p", role: "people", col: 1, row: 1, cols: 4 }] }) as MindSet;
    expect(read.regions[0]).toMatchObject({ private: true, collapsed: true });
  });
});

describe("readMind: other versions are kept, not replaced", () => {
  test("nothing stored, or not a board at all, is none", () => {
    for (const text of [null, "", "not json", "[]", "null", "3", '"x"', "{}", '{"cards":[]}']) {
      expect(readMind(text).kind, String(text)).toBe("none");
    }
  });

  test("any version but this build's is foreign, and keeps its text", () => {
    for (const version of [2, 0, "1", null, 1.5, 99]) {
      const text = JSON.stringify({ version, regions: [], cards: [{ anything: true }] });
      expect(readMind(text)).toEqual({ kind: "foreign", text });
    }
  });

  test("this version with a container of the wrong kind is foreign too", () => {
    for (const bad of [{ cards: {} }, { regions: "x" }, { tray: 1 }, { links: [] }, { muted: {} }]) {
      expect(readMind(JSON.stringify({ version: 1, ...bad })).kind).toBe("foreign");
    }
  });

  test("this version with containers missing reads as an empty board", () => {
    const read = readMind('{"version":1}');
    expect(read.kind).toBe("board");
    if (read.kind === "board") expect(serializeMindSet(read.set)).toBe(serializeMindSet(EMPTY_MIND));
  });
});

describe("parse and serialize fuzz", () => {
  // Like the tile parser's fuzz: random edits to a real board's JSON never
  // throw, always come back settled, and round trip exactly.
  const VALUES: unknown[] = [
    null, undefined, 0, -1, 1, 2, 3, 13, 1e9, Number.NaN, "", "x", "loose", "making", "?g",
    true, false, [], {}, [1], { kind: "concern", path: "P/A.md" }, { kind: "idea", id: "q", text: "w", path: null },
    { kind: "lane" }, { kind: "mystery", id: "x" }, "concern:P/A.md", "group:g1",
  ];

  function mutate(value: unknown, random: () => number, depth: number): unknown {
    if (depth > 4 || random() < 0.15) return VALUES[Math.floor(random() * VALUES.length)];
    if (Array.isArray(value)) {
      const out = value.map((item) => (random() < 0.3 ? mutate(item, random, depth + 1) : item));
      if (random() < 0.2) out.push(mutate(out[0], random, depth + 1));
      if (random() < 0.2) out.splice(Math.floor(random() * out.length), 1);
      return out;
    }
    if (value !== null && typeof value === "object") {
      const out: Record<string, unknown> = { ...(value as Record<string, unknown>) };
      for (const key of Object.keys(out)) {
        if (key === "version" && random() < 0.95) continue;
        if (random() < 0.3) out[key] = mutate(out[key], random, depth + 1);
        else if (random() < 0.05) delete out[key];
      }
      return out;
    }
    return VALUES[Math.floor(random() * VALUES.length)];
  }

  test("400 mutated boards", () => {
    const random = seeded(0x3a1d);
    const bases = [JSON.parse(serializeMindSet(smallBoard())), JSON.parse(serializeMindSet(sampleBoard()))];
    let boards = 0;
    for (let round = 0; round < 400; round += 1) {
      const raw = mutate(bases[round % 2], random, 0);
      const text = JSON.stringify(raw);
      const read = readMind(text === undefined ? null : text);
      if (read.kind !== "board") continue;
      boards += 1;
      const set = read.set;
      expect(settle(set)).toBe(set);
      const again = readMind(serializeMindSet(set));
      expect(again.kind).toBe("board");
      if (again.kind === "board") expect(serializeMindSet(again.set)).toBe(serializeMindSet(set));
      // Every card in a region that exists, every pile one level deep.
      const regions = new Set(set.regions.map((region) => region.id));
      const ids = new Map(set.cards.map((card) => [card.id, card]));
      for (const card of set.cards) {
        expect(regions.has(card.region)).toBe(true);
        if (card.pile !== undefined) {
          const root = ids.get(card.pile);
          expect(root?.pile).toBeUndefined();
          expect(root?.region).toBe(card.region);
        }
      }
    }
    // Most mutations leave a readable board: the fuzz is not just bouncing off.
    expect(boards).toBeGreaterThan(200);
  });

  test("random garbage strings never throw", () => {
    const random = seeded(0xbad);
    const pieces = ['{"version":1', ',"cards":[', "]", "}", "{", '"id":"x"', ',"ref":', "null", '"', ":", ","];
    for (let round = 0; round < 300; round += 1) {
      let raw = "";
      const length = Math.floor(random() * 30);
      for (let n = 0; n < length; n += 1) raw += pieces[Math.floor(random() * pieces.length)];
      expect(() => readMind(raw)).not.toThrow();
    }
  });
});
