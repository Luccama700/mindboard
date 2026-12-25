// The Mind's undo: the last 20 boards, each with what was done to leave it.
//
// A snapshot ring, like the desk's: the board before each op is pushed with a
// label ("moved Short film"), and Undo hands back the newest. It never times
// out and lives in memory only; a reload starts with an empty ring, and the
// board itself is already saved. Pure and immutable: every call returns a new
// ring and leaves the old one as it was.

import type { MindChange } from "./store";
import type { MindSet } from "./types";

export const UNDO_DEPTH = 20;

export interface UndoEntry {
  /** The board as it was before. */
  set: MindSet;
  /** What was done to it, for "Undo: moved Short film". */
  label: string;
}

export interface UndoRing {
  /** Oldest first, newest last, never more than UNDO_DEPTH. */
  entries: readonly UndoEntry[];
}

export const EMPTY_UNDO: UndoRing = Object.freeze({ entries: Object.freeze([]) as readonly UndoEntry[] });

export function pushUndo(ring: UndoRing, before: MindSet, label: string): UndoRing {
  const entries = [...ring.entries, { set: before, label }];
  return { entries: entries.length > UNDO_DEPTH ? entries.slice(entries.length - UNDO_DEPTH) : entries };
}

/** The newest entry, or null when there is nothing to undo. */
export function peekUndo(ring: UndoRing): UndoEntry | null {
  return ring.entries.length === 0 ? null : ring.entries[ring.entries.length - 1];
}

/** Take the newest entry off: the board to go back to and the ring without it. */
export function popUndo(ring: UndoRing): { ring: UndoRing; entry: UndoEntry } | null {
  const entry = peekUndo(ring);
  if (entry === null) return null;
  return { ring: { entries: ring.entries.slice(0, -1) }, entry };
}

/**
 * Apply an op's result with undo: the board before is pushed only when the op
 * changed something, so a refused move leaves no empty step behind.
 */
export function record(
  ring: UndoRing,
  before: MindSet,
  change: MindChange,
  label: string,
): { ring: UndoRing; set: MindSet } {
  if (change.event === null) return { ring, set: before };
  return { ring: pushUndo(ring, before, label), set: change.set };
}
