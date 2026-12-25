// Lane D: what the person does to the board, and where it is kept. Every
// input is deep frozen, so a mutation inside an op throws.

import { describe, expect, test } from "vitest";

import { LOOSE, MIND_CARD_CAP, readMind, serializeMindSet, settle } from "@/app/lib/v2/mind/parse";
import {
  MIND_KEY,
  ROOM_KEY,
  addIdea,
  addRegion,
  collapseRegion,
  fileCard,
  loadMind,
  loadRoom,
  moveCard,
  moveRegion,
  muteConcern,
  pileCard,
  pileFromTray,
  pileOf,
  placeFromTray,
  positionOf,
  regionIdFor,
  removeCard,
  removeRegion,
  renameRegion,
  resizeCard,
  resizeRegion,
  saveMind,
  saveRoom,
  setRegionPrivate,
  shiftRegion,
  topCards,
  unmuteConcern,
  unpileCard,
  type MindStorage,
} from "@/app/lib/v2/mind/store";
import type { MindSet } from "@/app/lib/v2/mind/types";

import { deepFreeze, smallBoard } from "./v2-mind-helpers";

const board = () => deepFreeze(smallBoard());
const ids = (set: MindSet, region: string) => topCards(set, region).map((card) => card.id);

describe("moving cards", () => {
  test("move puts a card at a place in another region, and it becomes the person's", () => {
    const before = board();
    const change = moveCard(before, "concern:P/A.md", LOOSE, 1);
    expect(ids(change.set, LOOSE)).toEqual(["idea:i1", "concern:P/A.md", "group:g1"]);
    expect(ids(change.set, "making")).toEqual(["concern:P/B.md", "concern:P/C.md"]);
    expect(change.set.cards.find((card) => card.id === "concern:P/A.md")?.placedBy).toBe("user");
    expect(change.event).toEqual({
      kind: "move",
      card: "concern:P/A.md",
      region: LOOSE,
      position: { at: 2, of: 3 },
    });
    expect(settle(change.set)).toBe(change.set);
  });

  test("move within a region reorders it", () => {
    const change = moveCard(board(), "concern:P/C.md", "making", 0);
    expect(ids(change.set, "making")).toEqual(["concern:P/C.md", "concern:P/A.md", "concern:P/B.md"]);
  });

  test("dropping a user card where it already is changes nothing, the same board back", () => {
    const before = board();
    const change = moveCard(before, "concern:P/B.md", "making", 1);
    expect(change.set).toBe(before);
    expect(change.event).toBeNull();
  });

  test("refusals say why and return the same board", () => {
    const before = board();
    expect(moveCard(before, "nope", "making", 0)).toEqual({ set: before, event: null, refused: "unknown-card" });
    expect(moveCard(before, "concern:P/A.md", "nowhere", 0).refused).toBe("unknown-region");
  });

  test("file puts a card at the end of a region", () => {
    const change = fileCard(board(), "concern:P/A.md", "people");
    expect(ids(change.set, "people")).toEqual(["concern:People/D.md", "concern:P/A.md"]);
    expect(change.event?.kind).toBe("file");
    expect(change.event?.position).toEqual({ at: 2, of: 2 });
  });

  test("place takes a thing out of the tray", () => {
    const change = placeFromTray(board(), "concern:P/E.md", "making", 0);
    expect(change.set.tray).toEqual([]);
    expect(ids(change.set, "making")[0]).toBe("concern:P/E.md");
    expect(change.set.cards.find((card) => card.id === "concern:P/E.md")?.placedBy).toBe("user");
    expect(change.event?.kind).toBe("place");
  });

  test("place is refused at the card cap", () => {
    const full = smallBoard();
    for (let n = full.cards.length; n < MIND_CARD_CAP; n += 1) {
      full.cards.push({ id: `task:t${n}`, ref: { kind: "task", id: `t${n}` }, region: LOOSE, index: n, size: 1, placedBy: "auto" });
    }
    const settled = deepFreeze(settle(full));
    const change = placeFromTray(settled, "concern:P/E.md", LOOSE, 0);
    expect(change.refused).toBe("cap");
    expect(change.set).toBe(settled);
  });

  test("resize makes a card two wide", () => {
    const change = resizeCard(board(), "concern:P/A.md", 2);
    expect(change.set.cards.find((card) => card.id === "concern:P/A.md")?.size).toBe(2);
    expect(resizeCard(board(), "group:g1", 2).event).toBeNull();
  });
});

describe("piles", () => {
  test("pile a card on another; the pile keeps the bottom card's place", () => {
    const change = pileCard(board(), "idea:i1", "concern:P/B.md");
    expect(change.event).toMatchObject({ kind: "pile", card: "idea:i1", onto: "concern:P/B.md", region: "making" });
    expect(pileOf(change.set, "concern:P/B.md").map((card) => card.id)).toEqual(["idea:i1"]);
    expect(ids(change.set, "making")).toEqual(["concern:P/A.md", "concern:P/B.md", "concern:P/C.md"]);
    expect(ids(change.set, LOOSE)).toEqual(["group:g1"]);
  });

  test("piling on a piled card joins its pile, and a pile brings its own pile along", () => {
    let set = pileCard(board(), "idea:i1", "concern:P/B.md").set;
    set = pileCard(set, "group:g1", "concern:P/C.md").set;
    set = pileCard(set, "concern:P/C.md", "idea:i1").set; // onto a card that is itself piled
    expect(pileOf(set, "concern:P/B.md").map((card) => card.id)).toEqual(["idea:i1", "concern:P/C.md", "group:g1"]);
    expect(settle(set)).toBe(set);
  });

  test("piling a card on itself or its own pile is refused", () => {
    const set = deepFreeze(pileCard(board(), "idea:i1", "concern:P/B.md").set);
    expect(pileCard(set, "concern:P/B.md", "idea:i1").refused).toBe("same");
    expect(pileCard(set, "idea:i1", "concern:P/B.md").refused).toBe("same");
    expect(pileCard(set, "idea:i1", "idea:i1").refused).toBe("same");
  });

  test("unpile puts the card just after its pile", () => {
    const piled = deepFreeze(pileCard(board(), "idea:i1", "concern:P/A.md").set);
    const change = unpileCard(piled, "idea:i1");
    expect(ids(change.set, "making")).toEqual(["concern:P/A.md", "idea:i1", "concern:P/B.md", "concern:P/C.md"]);
    expect(change.event?.position).toEqual({ at: 2, of: 4 });
    expect(unpileCard(board(), "idea:i1").refused).toBe("same");
  });

  test("pile straight from the tray", () => {
    const change = pileFromTray(board(), "concern:P/E.md", "concern:P/A.md");
    expect(change.event?.kind).toBe("pile");
    expect(pileOf(change.set, "concern:P/A.md").map((card) => card.id)).toEqual(["concern:P/E.md"]);
    expect(change.set.tray).toEqual([]);
  });

  test("removing a pile's bottom card leaves the pile in its place", () => {
    let set = pileCard(board(), "idea:i1", "concern:P/B.md").set;
    set = pileCard(set, "group:g1", "concern:P/B.md").set;
    const change = removeCard(deepFreeze(set), "concern:P/B.md");
    expect(ids(change.set, "making")).toEqual(["concern:P/A.md", "idea:i1", "concern:P/C.md"]);
    expect(pileOf(change.set, "idea:i1").map((card) => card.id)).toEqual(["group:g1"]);
  });
});

describe("mute and ideas", () => {
  test("mute takes the concern off the board and the tray, and lists it", () => {
    const off = muteConcern(board(), "P/A.md");
    expect(off.set.cards.some((card) => card.id === "concern:P/A.md")).toBe(false);
    expect(off.set.muted).toEqual(["P/Z.md", "P/A.md"]);
    const tray = muteConcern(board(), "P/E.md");
    expect(tray.set.tray).toEqual([]);
    expect(muteConcern(deepFreeze(off.set), "P/A.md").refused).toBe("same");
    expect(unmuteConcern(deepFreeze(off.set), "P/A.md").set.muted).toEqual(["P/Z.md"]);
  });

  test("an idea typed on the board waits in the tray with its own words", () => {
    const change = addIdea(board(), "i2", "  buy more clay  ");
    expect(change.set.tray.at(-1)).toEqual({ kind: "idea", id: "i2", text: "buy more clay", path: null });
    expect(addIdea(board(), "i3", "   ").refused).toBe("empty");
    expect(addIdea(board(), "i1", "again").refused).toBe("same");
  });
});

describe("regions", () => {
  test("a new region takes the first free spot, named and with an id from its name", () => {
    const change = addRegion(board(), "Winter plans");
    const region = change.set.regions.find((r) => r.id === "winter-plans");
    expect(region).toMatchObject({ name: "Winter plans", private: false, collapsed: false, cols: 6 });
    expect(change.event).toEqual({ kind: "region-add", region: "winter-plans" });
    expect(regionIdFor(change.set, "Winter plans")).toBe("winter-plans-2");
    // Nothing overlaps after it.
    const regions = change.set.regions;
    for (const x of regions) for (const y of regions) {
      if (x === y || x.row !== y.row) continue;
      expect(x.col + x.cols <= y.col || y.col + y.cols <= x.col).toBe(true);
    }
  });

  test("moving a region onto another pushes that one down, nothing else moves", () => {
    const change = moveRegion(board(), "people", 1, 1);
    const people = change.set.regions.find((r) => r.id === "people");
    const making = change.set.regions.find((r) => r.id === "making");
    expect(people).toMatchObject({ col: 1, row: 1 });
    expect(making?.row).toBe(2);
    expect(change.set.cards).toEqual(board().cards);
  });

  test("resize snaps to the grid widths and stays on the grid", () => {
    const change = resizeRegion(board(), "people", 5);
    expect(change.set.regions.find((r) => r.id === "people")).toMatchObject({ cols: 6, col: 7 });
  });

  test("collapse, rename, private", () => {
    expect(collapseRegion(board(), "making", true).set.regions[0].collapsed).toBe(true);
    expect(renameRegion(board(), "making", "made").set.regions[0].name).toBe("made");
    expect(renameRegion(board(), "making", " ").refused).toBe("empty");
    const priv = setRegionPrivate(board(), "making", true).set.regions[0];
    expect(priv).toMatchObject({ private: true, collapsed: true });
  });

  test("shift swaps a region with its neighbour in reading order", () => {
    const change = shiftRegion(board(), "loose", -1);
    const order = [...change.set.regions].sort((a, b) => a.row - b.row || a.col - b.col).map((r) => r.id);
    expect(order.indexOf("loose")).toBeLessThan(order.indexOf("people"));
    expect(shiftRegion(board(), "making", -1).refused).toBe("same");
  });

  test("removing a region files its cards at the end of loose, in order; loose cannot go", () => {
    const change = removeRegion(board(), "making");
    expect(ids(change.set, LOOSE)).toEqual(["idea:i1", "group:g1", "concern:P/A.md", "concern:P/B.md", "concern:P/C.md"]);
    expect(change.set.cards).toHaveLength(6);
    expect(removeRegion(board(), LOOSE).refused).toBe("loose");
  });
});

describe("positions", () => {
  test("a piled card reports its pile's place", () => {
    const set = pileCard(board(), "idea:i1", "concern:P/C.md").set;
    expect(positionOf(set, "idea:i1")).toEqual({ at: 3, of: 3 });
  });
});

describe("storage", () => {
  class Memory implements MindStorage {
    items = new Map<string, string>();
    getItem(key: string) {
      return this.items.get(key) ?? null;
    }
    setItem(key: string, value: string) {
      this.items.set(key, value);
    }
  }

  test("saves and loads the board", () => {
    const storage = new Memory();
    expect(loadMind(storage)).toEqual({ kind: "none" });
    expect(saveMind(storage, board())).toBe("saved");
    const read = loadMind(storage);
    expect(read.kind).toBe("board");
    if (read.kind === "board") expect(serializeMindSet(read.set)).toBe(serializeMindSet(board()));
  });

  test("never writes over a board of another version unless told to start over", () => {
    const storage = new Memory();
    const newer = JSON.stringify({ version: 2, regions: [], everything: "the person's latest" });
    storage.setItem(MIND_KEY, newer);
    expect(loadMind(storage)).toEqual({ kind: "foreign", text: newer });
    expect(saveMind(storage, board())).toBe("kept-foreign");
    expect(storage.getItem(MIND_KEY)).toBe(newer);
    expect(saveMind(storage, board(), { replaceForeign: true })).toBe("saved");
    expect(readMind(storage.getItem(MIND_KEY)).kind).toBe("board");
  });

  test("writes over what is not a board at all", () => {
    const storage = new Memory();
    storage.setItem(MIND_KEY, "garbage");
    expect(saveMind(storage, board())).toBe("saved");
  });

  test("a storage that throws is nothing stored and a failed save", () => {
    const broken: MindStorage = {
      getItem: () => {
        throw new Error("denied");
      },
      setItem: () => {
        throw new Error("full");
      },
    };
    expect(loadMind(broken)).toEqual({ kind: "none" });
    expect(saveMind(broken, board())).toBe("failed");
    expect(loadRoom(broken)).toBe(false);
    expect(saveRoom(broken, true)).toBe(false);
  });

  test("room view is per device, under its own key", () => {
    const storage = new Memory();
    expect(loadRoom(storage)).toBe(false);
    saveRoom(storage, true);
    expect(storage.getItem(ROOM_KEY)).toBe("1");
    expect(loadRoom(storage)).toBe(true);
    expect(storage.getItem(MIND_KEY)).toBeNull();
  });
});
