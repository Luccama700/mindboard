// The stage 1 fix pass on the three moves: a drop held too long over a card
// in the other region piles, and that still finishes move 1; the replay asks
// for any filing once Short film is on the board; the phone's words name only
// controls a phone has.

import { describe, expect, test } from "vitest";

import { MOVES_COPY } from "@/app/v2/_desk/tutorial/copy";
import { finishes } from "@/app/v2/_desk/tutorial/moves";

describe("move 1", () => {
  test("a pile into another region finishes it, a pile inside the same region does not", () => {
    expect(finishes("file", { op: "pile", event: { kind: "pile", region: "making" }, from: "loose" })).toBe(true);
    // From the tray the region it was in is not known: it counts, as a place does.
    expect(finishes("file", { op: "place", event: { kind: "pile", region: "making" } })).toBe(true);
    expect(finishes("file", { op: "pile", event: { kind: "pile", region: "making" }, from: "making" })).toBe(false);
  });
});

describe("the words", () => {
  test("the phone never asks to hold, and names Place in... and the card menu", () => {
    expect(MOVES_COPY.steps.file.phone).toContain("Place in...");
    expect(MOVES_COPY.steps.pile.phone).toContain("Pile with...");
    for (const words of [MOVES_COPY.steps.file, MOVES_COPY.steps.pile, MOVES_COPY.fileAgain]) {
      expect(words.phone).not.toMatch(/\bHold\b/);
    }
    // A tray item has no menu and no Space pick-up: step 1's other way is its button.
    expect(MOVES_COPY.steps.file.other).not.toMatch(/Space|menu/);
  });

  test("no em or en dash anywhere in the moves' words", () => {
    expect(JSON.stringify(MOVES_COPY)).not.toMatch(/[\u2013\u2014]/);
  });
});
