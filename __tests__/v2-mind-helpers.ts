// Shared helpers for the Mind engine's tests. Not a test file itself.

import type { MindSet } from "@/app/lib/v2/mind/types";

/** mulberry32: a seeded generator, so a failure can be run again. */
export function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Freeze all the way down, so any mutation inside the engine throws. */
export function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const key of Object.keys(value)) deepFreeze((value as Record<string, unknown>)[key]);
  }
  return value;
}

/** A small board to work on, with every kind of thing in it. */
export function smallBoard(): MindSet {
  return {
    version: 1,
    regions: [
      { id: "making", name: "making", role: "projects", private: false, col: 1, row: 1, cols: 8, collapsed: false },
      { id: "people", name: "people", role: "people", private: true, col: 9, row: 1, cols: 4, collapsed: true },
      { id: "loose", name: "loose", private: false, col: 1, row: 2, cols: 12, collapsed: false },
    ],
    cards: [
      { id: "concern:P/A.md", ref: { kind: "concern", path: "P/A.md" }, region: "making", index: 0, size: 1, placedBy: "auto" },
      { id: "concern:P/B.md", ref: { kind: "concern", path: "P/B.md" }, region: "making", index: 1, size: 1, placedBy: "user" },
      { id: "concern:P/C.md", ref: { kind: "concern", path: "P/C.md" }, region: "making", index: 2, size: 1, placedBy: "auto" },
      { id: "concern:People/D.md", ref: { kind: "concern", path: "People/D.md" }, region: "people", index: 0, size: 1, placedBy: "auto" },
      { id: "idea:i1", ref: { kind: "idea", id: "i1", text: "an idea, only here", path: null }, region: "loose", index: 0, size: 1, placedBy: "user" },
      { id: "group:g1", ref: { kind: "group", id: "g1" }, region: "loose", index: 1, size: 2, placedBy: "auto" },
    ],
    tray: [{ kind: "concern", path: "P/E.md" }],
    links: { "P/A.md": "g2" },
    muted: ["P/Z.md"],
  };
}
