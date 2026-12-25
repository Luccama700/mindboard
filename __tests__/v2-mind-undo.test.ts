// Lane D: undo. Twenty steps deep; doing any run of ops and then undoing them
// all gives back exactly the board you started from.

import { describe, expect, test } from "vitest";

import { sampleMind } from "@/app/lib/v2/fixtures/sample-mind";
import { serializeMindSet } from "@/app/lib/v2/mind/parse";
import {
  addIdea,
  addRegion,
  clearConcernLink,
  collapseRegion,
  confirmConcernLink,
  fileCard,
  linkConcern,
  moveCard,
  moveRegion,
  muteConcern,
  pileCard,
  placeFromTray,
  removeCard,
  resizeRegion,
  unmuteConcern,
  unpileCard,
  type MindChange,
} from "@/app/lib/v2/mind/store";
import { refKey } from "@/app/lib/v2/mind/parse";
import { EMPTY_UNDO, UNDO_DEPTH, peekUndo, popUndo, pushUndo, record, type UndoRing } from "@/app/lib/v2/mind/undo";
import type { MindSet } from "@/app/lib/v2/mind/types";

import { deepFreeze, seeded, smallBoard } from "./v2-mind-helpers";

function randomOp(set: MindSet, random: () => number, step: number): MindChange {
  const pick = <T,>(list: readonly T[]): T => list[Math.floor(random() * list.length)];
  const cards = set.cards;
  const regions = set.regions.map((region) => region.id);
  const card = cards.length > 0 ? pick(cards).id : "none";
  const other = cards.length > 0 ? pick(cards).id : "none";
  switch (Math.floor(random() * 16)) {
    case 0:
      return moveCard(set, card, pick(regions), Math.floor(random() * 6));
    case 1:
      return fileCard(set, card, pick(regions));
    case 2:
      return pileCard(set, card, other);
    case 3:
      return unpileCard(set, card);
    case 4:
      return set.tray.length > 0 ? placeFromTray(set, refKey(pick(set.tray)), pick(regions), 0) : addIdea(set, `n${step}`, "x");
    case 5:
      return removeCard(set, card);
    case 6:
      return addIdea(set, `idea-${step}`, `thought ${step}`);
    case 7:
      return addRegion(set, `region ${step % 3}`);
    case 8:
      return moveRegion(set, pick(regions), 1 + Math.floor(random() * 12), 1 + Math.floor(random() * 5));
    case 9:
      return resizeRegion(set, pick(regions), 1 + Math.floor(random() * 12));
    case 10:
      return collapseRegion(set, pick(regions), random() < 0.5);
    case 11:
    case 12: {
      const concerns = cards.filter((c) => c.ref.kind === "concern");
      const path = concerns.length > 0 && concerns[0].ref.kind === "concern" ? pick(concerns).ref : null;
      if (path === null || path.kind !== "concern") return unpileCard(set, card);
      const groups = ["g1", "g2", "g3"];
      const which = Math.floor(random() * 3);
      if (which === 0) return linkConcern(set, path.path, pick(groups));
      if (which === 1) return confirmConcernLink(set, path.path);
      return clearConcernLink(set, path.path);
    }
    case 13:
      return set.muted.length > 0 ? unmuteConcern(set, pick(set.muted)) : unpileCard(set, card);
    default: {
      const concern = cards.find((c) => c.ref.kind === "concern");
      return concern && concern.ref.kind === "concern" ? muteConcern(set, concern.ref.path) : unpileCard(set, card);
    }
  }
}

describe("undo", () => {
  test("do then undo is the identity, over 400 seeded ops", () => {
    const random = seeded(0x00d0);
    for (const start of [smallBoard(), sampleMind().initial as MindSet]) {
      let set = deepFreeze(start);
      const original = serializeMindSet(set);
      // In runs of at most 20, so every step is still on the ring.
      for (let run = 0; run < 20; run += 1) {
        const runStart = serializeMindSet(set);
        let ring: UndoRing = EMPTY_UNDO;
        for (let step = 0; step < UNDO_DEPTH; step += 1) {
          const change = randomOp(set, random, run * 100 + step);
          const next = record(ring, set, change, `step ${step}`);
          if (change.event === null) expect(next.set).toBe(set);
          ring = next.ring;
          set = deepFreeze(next.set);
        }
        const after = set;
        let popped = popUndo(ring);
        while (popped !== null) {
          set = popped.entry.set;
          ring = popped.ring;
          popped = popUndo(ring);
        }
        expect(serializeMindSet(set)).toBe(runStart);
        set = after;
      }
      // The starting board itself was never touched.
      expect(serializeMindSet(start)).toBe(original);
    }
  });

  test("keeps twenty steps, newest on top, with its label", () => {
    let ring: UndoRing = EMPTY_UNDO;
    const board = deepFreeze(smallBoard());
    for (let n = 0; n < 25; n += 1) ring = pushUndo(ring, board, `moved ${n}`);
    expect(ring.entries).toHaveLength(UNDO_DEPTH);
    expect(peekUndo(ring)?.label).toBe("moved 24");
    expect(ring.entries[0].label).toBe("moved 5");
    expect(popUndo(EMPTY_UNDO)).toBeNull();
  });

  test("a refused op leaves no empty step", () => {
    const board = deepFreeze(smallBoard());
    const result = record(EMPTY_UNDO, board, moveCard(board, "nope", "loose", 0), "moved nothing");
    expect(result.ring).toBe(EMPTY_UNDO);
    expect(result.set).toBe(board);
  });
});
