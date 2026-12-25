// The three moves and the first-open hints, as a pure state machine.
//
// A STEP FINISHES ON THE ENGINE EVENT, never on the gesture. The Mind tells the
// page every change as a `mb-v2-mind` event ({ op, via, event }, see
// use-mind-board.ts), whether a drag, the menu or a key made it, so the step
// reads the event's kind and ignores `via`:
//   1. file: a card went into a region (the engine's "place", "file" or "move").
//      A "move" or "file" counts only when the card ended in ANOTHER region
//      than the one it was in: a reorder inside its own region, or a resize
//      (which the engine also tells as "move"), is not filing. The region it
//      was in is read by the store (store.ts) before the board is drawn again.
//   2. pile: a card was piled on another (the engine's "pile")
//   3. undo: Undo took a step back (op "undo")
// Only the step on screen listens; an earlier or later event does nothing.
// Skipping counts as done.
//
// SAVED IN THIS BROWSER under "mb-v2-moves" (the sample's storage, section 6).
// A saved text of a newer version is never written over: the tutorial then
// acts as already seen, and keeps whatever it changes in memory only.

import { MOVE_STEPS, type MoveStep } from "./copy";

export const MOVES_KEY = "mb-v2-moves";
export const MOVES_VERSION = 1;

export interface MovesState {
  version: 1;
  /** The offer was answered (Show me, Not now, Skip, or the moves finished). */
  seen: boolean;
  /** Finished or skipped at least once. */
  done: boolean;
  /**
   * The step on screen, 0 to 2, or 3 for the closing line. Null when the moves
   * are not running.
   */
  at: number | null;
  /** The hints dismissed or used, by id. */
  hints: string[];
}

export const FIRST_MOVES: MovesState = Object.freeze({
  version: 1,
  seen: false,
  done: false,
  at: null,
  hints: Object.freeze([]) as unknown as string[],
});

/** What the Mind's event says, as far as the moves care. */
export interface MindSignal {
  op: string;
  event: { kind: string; region?: string } | null;
  /**
   * The region the event's card was in before the change. Undefined when it is
   * not known (the card was not on screen): the change then counts as filing.
   */
  from?: string;
}

/**
 * HINTS COUNT AS USED ONCE THE PERSON DOES WHAT THEY TEACH (section 6, layer
 * 3), whether the hint was on screen or not:
 *   - mind: a thing placed from the tray (store.ts hears the Mind's "place");
 *   - calendar: a concern focused on the Mind (hints.tsx, from the provider);
 *   - today: a part of the heads-up line pressed (heads-up.tsx).
 * Forecast's and lanes' have no act of their own here: dismissing is the way.
 */
export const HINT_USED_BY = { place: "mind", focus: "calendar", headsUp: "today" } as const;

export type MovesAction =
  | { type: "show" }
  | { type: "notNow" }
  | { type: "skip" }
  | { type: "close" }
  | { type: "signal"; signal: MindSignal }
  | { type: "dismissHint"; id: string }
  | { type: "resetHints" };

/** The step on screen, or null when none is (not running, or the closing line). */
export function stepOf(state: MovesState): MoveStep | null {
  if (state.at === null) return null;
  return MOVE_STEPS[state.at] ?? null;
}

/** Whether a Mind event finishes this step. */
export function finishes(step: MoveStep, signal: MindSignal): boolean {
  switch (step) {
    case "file": {
      const event = signal.event;
      if (event === null) return false;
      if (event.kind === "place") return true;
      // A drop held a moment too long over a card in the region piles instead
      // of filing; the card still went into the other region, so it counts.
      // (From the tray, `from` is not known, as for "place".)
      if (event.kind === "pile") return signal.from === undefined || event.region === undefined || signal.from !== event.region;
      if (event.kind !== "file" && event.kind !== "move") return false;
      return signal.from === undefined || event.region === undefined || signal.from !== event.region;
    }
    case "pile":
      return signal.event !== null && signal.event.kind === "pile";
    case "undo":
      return signal.op === "undo";
  }
}

export function movesReducer(state: MovesState, action: MovesAction): MovesState {
  switch (action.type) {
    case "show":
      return { ...state, seen: true, at: 0 };
    case "notNow":
      return state.seen && state.at === null ? state : { ...state, seen: true, at: null };
    case "skip":
      return { ...state, seen: true, done: true, at: null };
    case "close":
      return state.at === null ? state : { ...state, at: null };
    case "signal": {
      const step = stepOf(state);
      if (step === null || !finishes(step, action.signal)) return state;
      const at = (state.at as number) + 1;
      return at >= MOVE_STEPS.length ? { ...state, at, done: true } : { ...state, at };
    }
    case "dismissHint":
      return state.hints.includes(action.id) ? state : { ...state, hints: [...state.hints, action.id] };
    case "resetHints":
      return state.hints.length === 0 ? state : { ...state, hints: [] };
  }
}

export type MovesRead =
  | { kind: "ok"; state: MovesState }
  /** Nothing saved, or a text no build can read: start fresh, and save over it. */
  | { kind: "fresh"; state: MovesState }
  /** A newer version: read as seen, never written over. */
  | { kind: "newer"; state: MovesState };

/** Reads a saved text tolerantly: only the known keys, each checked. */
export function parseMoves(text: string | null): MovesRead {
  if (text === null) return { kind: "fresh", state: FIRST_MOVES };
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { kind: "fresh", state: FIRST_MOVES };
  }
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return { kind: "fresh", state: FIRST_MOVES };
  }
  const record = raw as Record<string, unknown>;
  if (typeof record.version === "number" && record.version > MOVES_VERSION) {
    return { kind: "newer", state: { ...FIRST_MOVES, seen: true, done: true } };
  }
  if (record.version !== MOVES_VERSION) return { kind: "fresh", state: FIRST_MOVES };
  const at =
    typeof record.at === "number" && Number.isInteger(record.at) && record.at >= 0 && record.at <= MOVE_STEPS.length
      ? record.at
      : null;
  const hints = Array.isArray(record.hints)
    ? [...new Set(record.hints.filter((id): id is string => typeof id === "string" && id.length <= 64))].slice(0, 64)
    : [];
  return {
    kind: "ok",
    state: {
      version: 1,
      seen: record.seen === true,
      done: record.done === true,
      at,
      hints,
    },
  };
}

export function serializeMoves(state: MovesState): string {
  return JSON.stringify({
    version: state.version,
    seen: state.seen,
    done: state.done,
    at: state.at,
    hints: state.hints,
  });
}
