"use client";

// Whether the practice board is open, for this page only. It is not saved and
// other tabs never hear of it: a lesson started in one tab must not open over
// whatever is being done in another, nor come back over the desk on a reload.

import { useSyncExternalStore } from "react";

import { MIND_PRACTICE_KEY } from "@/app/lib/v2/mind/store";

import { UNDO_SUFFIX } from "../../_components/mind/use-mind-board";
import { useDeskDataMaybe } from "../desk-data-provider";
import { dispatchMoves } from "./store";

let open = false;
let opener: HTMLElement | null = null;
const listeners = new Set<() => void>();

function set(next: boolean): void {
  if (open === next) return;
  open = next;
  for (const listener of listeners) listener();
}

/** Forgets the practice board, and only it: no other key is ever touched here. */
export function clearPractice(): void {
  try {
    window.localStorage.removeItem(MIND_PRACTICE_KEY);
    window.sessionStorage.removeItem(MIND_PRACTICE_KEY + UNDO_SUFFIX);
  } catch {
    // Storage refused: nothing was kept, so there is nothing to forget.
  }
}

/** Opens a fresh practice board on move 1. */
export function openPractice(): void {
  clearPractice();
  opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  dispatchMoves({ type: "show" });
  set(true);
}

export function closePractice(): void {
  set(false);
}

let boards = 0;

/**
 * Said by the practice board while it is drawn. When the desk goes with the
 * board open (Back on a phone, a link), the board is closed with it, or coming
 * back would open a fresh one over the desk. A moment later, not at once: a
 * board drawn again in the same breath (a new day, React's double mount in
 * development) is still open.
 */
export function holdPractice(): () => void {
  boards += 1;
  return () => {
    boards -= 1;
    queueMicrotask(() => {
      if (boards === 0) closePractice();
    });
  };
}

/** What had the focus when the practice board opened. */
export function practiceOpener(): HTMLElement | null {
  return opener;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function usePracticeOpen(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => open,
    () => false,
  );
}

/**
 * Whether this desk holds somebody's own things rather than the invented
 * sample: the three moves then run on the practice board. A part drawn with no
 * desk around it (a test) is neither, and keeps the moves on the board it has.
 */
export function useOwnDesk(): boolean {
  const desk = useDeskDataMaybe();
  return desk !== null && desk.mind?.sample !== true;
}
