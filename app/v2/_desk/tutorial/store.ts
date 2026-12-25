"use client";

// The moves and hints as one tiny external store over this browser's storage,
// shared by everything that shows them: the rail's ? (desk-rail.tsx), the
// moves card and the hints (workspace.tsx). No props travel between them, so
// the rail and the workspace stay siblings that know nothing of each other.
//
// HYDRATION AGREES WITH THE SERVER. The server cannot know what this browser
// saw, so its snapshot is "not read yet" and nothing that depends on it is
// drawn there; the saved state arrives as a store change straight after.
//
// THE MIND'S EVENTS. While anything is subscribed, one listener on window hears
// every `mb-v2-mind` event the board tells the page and hands it to the
// reducer, which finishes the step on screen when the event is its own.

import { useCallback, useSyncExternalStore } from "react";

import { MIND_EVENT, type MindEventDetail } from "../../_components/mind/use-mind-board";
import { MOVES_COPY, MOVE_STEPS, fill } from "./copy";
import {
  HINT_USED_BY,
  MOVES_KEY,
  movesReducer,
  parseMoves,
  serializeMoves,
  type MovesAction,
  type MovesState,
} from "./moves";

const listeners = new Set<() => void>();

/**
 * What the store holds when storage cannot: a newer version left untouched, or
 * a write the browser refused. Once set, every change stays here for the page.
 */
let memory: string | null = null;

function readText(): string | null {
  if (memory !== null) return memory;
  try {
    return window.localStorage.getItem(MOVES_KEY);
  } catch {
    return null;
  }
}

function notify(): void {
  for (const listener of listeners) listener();
}

/** One change to the moves, saved. Works with no component mounted. */
export function dispatchMoves(action: MovesAction): MovesState {
  const read = parseMoves(readText());
  const next = movesReducer(read.state, action);
  if (next === read.state) return next;
  const text = serializeMoves(next);
  if (memory !== null || read.kind === "newer") {
    memory = text;
  } else {
    try {
      window.localStorage.setItem(MOVES_KEY, text);
    } catch {
      memory = text;
    }
  }
  notify();
  return next;
}

/**
 * The region a card is drawn in now. The Mind tells its event from inside the
 * change, before React draws the board again, so this is where the card was
 * BEFORE it: what tells a move into another region from a reorder inside its
 * own. A held card (keyboard) stays drawn where it was until it is dropped.
 * Undefined when the card is not on screen.
 */
export function regionDrawn(card: string): string | undefined {
  if (typeof document === "undefined") return undefined;
  const quoted = card.replace(/["\\]/g, "\\$&");
  // The practice board, while it is open, is the one being changed.
  const board = document.querySelector("[data-mind-practice]") ?? document;
  const element = board.querySelector(`[data-mind-card="${quoted}"]`);
  return element?.closest("[data-mind-region]")?.getAttribute("data-mind-region") ?? undefined;
}

/** How many desks of somebody's own are on this page (one, or none). */
let ownDesks = 0;

/**
 * Said by a desk that holds the person's own things, for as long as it is on
 * the page. There the moves run on the practice board only, so while that is
 * closed nothing done on the desk is a step: a lesson left half done (the page
 * closed, or open in another tab) must not go on over somebody's real cards.
 */
export function holdOwnDesk(): () => void {
  ownDesks += 1;
  return () => {
    ownDesks -= 1;
  };
}

function lessonHere(): boolean {
  return ownDesks === 0 || document.querySelector("[data-mind-practice]") !== null;
}

function onMind(event: Event): void {
  const detail = (event as CustomEvent<MindEventDetail>).detail;
  if (detail === undefined || detail === null) return;
  if (lessonHere()) onStep(detail);
  // Placing a thing from the tray is what the Mind's hint teaches: it is used.
  if (detail.event?.kind === "place") dispatchMoves({ type: "dismissHint", id: HINT_USED_BY.place });
}

function onStep(detail: MindEventDetail): void {
  const card = detail.event?.card;
  const from = card === undefined ? undefined : regionDrawn(card);
  const before = parseMoves(readText()).state.at;
  const after = dispatchMoves({ type: "signal", signal: { op: detail.op, event: detail.event, from } }).at;
  if (before !== null && after !== null && after > before) tellDone(after);
}

// ------------------------------------------------------------ what is said

const sayers = new Set<(text: string) => void>();

/**
 * Hears each sentence the moves say when a step this page saw finish is done:
 * "Move 1 done.", and with the last one the closing line. Never on a mount, and
 * never for a change another tab made (that arrives as a storage event, which
 * only redraws). The moves card hands them to the Mind's provider, which is how
 * they reach the desk's one live region.
 */
export function onMovesSaid(listener: (text: string) => void): () => void {
  sayers.add(listener);
  return () => {
    sayers.delete(listener);
  };
}

/** What finishing a step says: the step's number, and the closing line after the last. */
export function doneSentence(at: number, practice = false): string {
  const done = fill(MOVES_COPY.stepDone, { n: at });
  return at >= MOVE_STEPS.length ? `${done} ${practice ? MOVES_COPY.closingOwn : MOVES_COPY.closing}` : done;
}

function tellDone(at: number): void {
  const text = doneSentence(at, document.querySelector("[data-mind-practice]") !== null);
  for (const listener of sayers) listener(text);
}

function onStorage(event: StorageEvent): void {
  if (event.key === null || event.key === MOVES_KEY) notify();
}

function subscribe(listener: () => void): () => void {
  if (listeners.size === 0) {
    window.addEventListener(MIND_EVENT, onMind);
    window.addEventListener("storage", onStorage);
  }
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      window.removeEventListener(MIND_EVENT, onMind);
      window.removeEventListener("storage", onStorage);
    }
  };
}

/** The server's snapshot: not read. */
const UNREAD = "\u0000unread";

function clientText(): string {
  return readText() ?? "";
}

function serverText(): string {
  return UNREAD;
}

export interface Moves {
  /** False on the server and in the first render: draw nothing that depends on it. */
  ready: boolean;
  state: MovesState;
  dispatch(action: MovesAction): void;
}

/** The moves and hints, and their one dispatch. */
export function useMoves(): Moves {
  const text = useSyncExternalStore(subscribe, clientText, serverText);
  const ready = text !== UNREAD;
  const state = parseMoves(ready && text !== "" ? text : null).state;
  const dispatch = useCallback((action: MovesAction) => {
    dispatchMoves(action);
  }, []);
  return { ready, state, dispatch };
}

/** For tests: forget what the page kept in memory. */
export function resetMovesMemory(): void {
  memory = null;
  notify();
}
