"use client";

// The board in this browser: read from storage under "mb-v2-mind", changed by
// ops, saved after each, with an undo ring of 20 that never times out.
//
// HYDRATION AGREES WITH THE SERVER. Storage is read through a tiny external
// store whose server snapshot is "nothing saved", so the first paint is the
// source's starting board (`initial`, or one laid out from the concerns) on
// both sides, and the saved board arrives as a store change straight after.
//
// A BOARD THIS BUILD CANNOT READ IS NEVER WRITTEN OVER. A saved text with a
// newer `version` (or one that is not a board at all) is left exactly as it
// is: the pane shows the starting board, says the saved one is kept, and any
// change made in this session lives in memory only.
//
// A SAVED TEXT THAT IS NO BOARD AT ALL (cut short by a write that never
// finished, or not JSON) does not lock anything: no build can read it. The pane
// starts from the starting board and says so, and before the first save over
// it the old text is copied, as it was, under "mb-v2-mind-unreadable".
//
// EVERY CHANGE IS ONE DISPATCH, whether a drag, a menu or a key made it, and
// each is told to the page as a `mb-v2-mind` event on window ({ op, via }), so
// the tutorial can finish a step on the engine event whichever path made it.

//
// ANOTHER TAB MAY HAVE SAVED SINCE. The browser tells the other tabs with a
// `storage` event, but a tab asleep in the background (a phone's, most of all)
// can miss it. So the saved text is read again when the tab comes back, and
// before every change: when it is not the one on screen, the change is made on
// the board that is really there, and Undo starts again from it. No tab ever
// writes an old board over a newer one.

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";

import type { MindScreenData, MindSet } from "@/app/lib/v2/mind/types";

import { carryThoughts, refreshed } from "@/app/lib/v2/mind/live";
import { keptCount, readMind, serializeMindSet } from "@/app/lib/v2/mind/parse";
import { MIND_KEY, MIND_SAMPLE_KEY, mindKeyFor, saveMind, type MindEvent } from "@/app/lib/v2/mind/store";

import { applyOpChange, boardFor, parseMind, type MindOp } from "./engine";

/** Where the person's board is kept in this browser's storage. */
export const MIND_STORAGE_KEY = MIND_KEY;

/** Where the sample's board is kept: never the person's key (store.ts `MIND_SAMPLE_KEY`). */
export const MIND_SAMPLE_STORAGE_KEY = MIND_SAMPLE_KEY;

/** Where a saved text that was no board is copied before it is saved over. */
export const MIND_UNREADABLE_KEY = "mb-v2-mind-unreadable";

/**
 * Where Undo is kept for this tab (sessionStorage, under the board's key plus
 * this), so a reload keeps it. It is tied to the board it was made on: when
 * the saved board is no longer that one (another tab changed it), the steps
 * are dropped, since going back to them would wipe the other tab's change.
 */
export const UNDO_SUFFIX = "-undo";

/** The event every change is told to the page as. */
export const MIND_EVENT = "mb-v2-mind";

/** How many steps Undo goes back. */
export const UNDO_DEPTH = 20;

/** Which path made a change. */
export type MindVia = "drag" | "menu" | "keyboard";

export interface MindEventDetail {
  op: MindOp["type"] | "undo";
  via: MindVia | "button";
  /** The engine's own event for the change (store.ts `MindEvent`); null for Undo. */
  event: MindEvent | null;
}

const listeners = new Set<() => void>();

function notify(): void {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function readKey(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function serverStored(): string | null {
  return null;
}

/**
 * Saves a board through the engine (store.ts `saveMind`, which never writes
 * over a board of another version unless `replace` says the person chose to
 * start over). False when it was not saved. `keep` is copied aside first.
 */
function writeStored(key: string, set: MindSet, keep: string | null = null, replace = false): boolean {
  try {
    // An account's board keeps its copy under the account's own key too.
    const aside = key.startsWith(`${MIND_KEY}:`) ? `${key}-unreadable` : MIND_UNREADABLE_KEY;
    if (keep !== null) window.localStorage.setItem(aside, keep);
    if (saveMind(window.localStorage, set, { key, replaceForeign: replace }) !== "saved") return false;
  } catch {
    return false;
  }
  notify();
  return true;
}

function tell(detail: MindEventDetail): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent<MindEventDetail>(MIND_EVENT, { detail }));
}

/** One step Undo can take back. */
export interface UndoStep {
  before: MindSet;
  /** "moved Short film", for "Undo: moved Short film". */
  label: string;
  /** The step names something room view hides (a private or money card): its label is never shown there. */
  secret: boolean;
}

/** Undo as this tab keeps it: the steps, and the saved text of the board they lead back from. */
interface KeptUndo {
  after: string;
  steps: Array<{ before: string; label: string; secret: boolean }>;
}

function readUndo(key: string, now: string | null): UndoStep[] {
  if (now === null) return [];
  try {
    const raw = JSON.parse(window.sessionStorage.getItem(key + UNDO_SUFFIX) ?? "null") as KeptUndo | null;
    if (raw === null || raw.after !== now || !Array.isArray(raw.steps)) return [];
    const out: UndoStep[] = [];
    for (const step of raw.steps.slice(-UNDO_DEPTH)) {
      if (typeof step?.before !== "string" || typeof step.label !== "string") return [];
      const read = readMind(step.before);
      if (read.kind !== "board") return [];
      out.push({ before: read.set, label: step.label.slice(0, 120), secret: step.secret === true });
    }
    return out;
  } catch {
    return [];
  }
}

function writeUndo(key: string, after: MindSet | null, steps: UndoStep[]): void {
  try {
    if (after === null || steps.length === 0) {
      window.sessionStorage.removeItem(key + UNDO_SUFFIX);
      return;
    }
    const kept: KeptUndo = {
      after: serializeMindSet(after),
      steps: steps.map((step) => ({ before: serializeMindSet(step.before), label: step.label, secret: step.secret })),
    };
    window.sessionStorage.setItem(key + UNDO_SUFFIX, JSON.stringify(kept));
  } catch {
    // Undo still works in this page; it is only not kept across a reload.
  }
}

export interface MindBoard {
  set: MindSet;
  /** True when a saved board this build cannot read is being kept untouched. */
  locked: boolean;
  /** True when the saved text was no board at all: the board starts fresh, and saves again. */
  unreadable: boolean;
  /**
   * Apply one op. `label` names it for Undo ("moved Short film"); `secret`
   * marks a label room view must not show. False when nothing changed (the
   * board another tab saved no longer has what the op names).
   */
  dispatch(op: MindOp, label: string, via: MindVia, secret?: boolean): boolean;
  /** Go back one step. Null when there is nothing to undo. */
  undo(via: MindVia | "button"): Pick<UndoStep, "label" | "secret"> | null;
  /** The label of the step Undo would go back, or null. */
  undoLabel: string | null;
  /** Whether that step's label is one room view hides. */
  undoSecret: boolean;
  /** True when Undo was emptied because another tab changed the board, until the next change here. */
  changedElsewhere: boolean;
  /** How many things on the board only a newer build can show: kept, not drawn. */
  kept: number;
  /** True while the browser refuses to save (storage full or blocked): changes last as long as the page. */
  unsaved: boolean;
  /**
   * Only for a locked board, and only when the person asks: copy the newer
   * board aside (under "mb-v2-mind-unreadable") and start this one over it.
   */
  startOver(): void;
  /** Put a whole board here (one opened from a file), as one step Undo takes back. False when it cannot be. */
  replace(next: MindSet, label: string): boolean;
}

export function useMindBoard(data: MindScreenData): MindBoard {
  const key = mindKeyFor(data);
  const read = useCallback(() => readKey(key), [key]);
  const stored = useSyncExternalStore(subscribe, read, serverStored);
  const parsed = useMemo(() => parseMind(stored), [stored]);
  // The engine's board to show: the source's own (or a first board laid out
  // from the concerns), and a saved one brought up to date (arrange.ts).
  const start = useMemo(() => boardFor(null, data), [data]);
  const saved = useMemo(() => (parsed.kind === "ok" ? refreshed(parsed.set, data) : null), [parsed, data]);
  const locked = parsed.kind === "unknown";
  const unreadable = parsed.kind === "corrupt";
  // Set when a change could not be saved (locked, or storage refused it).
  const [memory, setMemory] = useState<MindSet | null>(null);
  const [ring, setRingState] = useState<UndoStep[]>([]);
  const [changedElsewhere, setChangedElsewhere] = useState(false);

  const set = memory ?? saved ?? start;

  // The saved text this tab last took in or wrote (undefined before the first
  // look), and its Undo, for a change made before the board is drawn again.
  const seen = useRef<string | null | undefined>(undefined);
  const steps = useRef<UndoStep[]>(ring);
  useLayoutEffect(() => {
    steps.current = ring;
  }, [ring]);

  // Undo kept by this tab comes back after the first paint (the server has
  // none), only when the saved board is still the one it was made on.
  useEffect(() => {
    const kept = readUndo(key, readKey(key));
    // After the first paint on purpose: the server has no Undo, and reading it
    // during render would make the first client render disagree with it.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (kept.length > 0) setRingState(kept);
  }, [key]);

  // ANOTHER TAB SAVED THE BOARD: read it again, and drop Undo, whose steps
  // were made on a board that is no longer there. Going back to one of them
  // would save over the other tab's change. (The storage event fires only in
  // the other tabs, never in the one that wrote.)
  const takeOther = useCallback(() => {
    if (steps.current.length > 0) setChangedElsewhere(true);
    steps.current = [];
    setRingState([]);
    writeUndo(key, null, []);
    // Changes this page could not save were made on a board that is gone too.
    setMemory(null);
    seen.current = readKey(key);
    notify();
  }, [key]);
  // Any redraw reads the saved text again, so it can bring in the other tab's
  // board with no event at all: Undo is emptied then too.
  useLayoutEffect(() => {
    if (seen.current === undefined) seen.current = readKey(key);
    else if (readKey(key) !== seen.current) takeOther();
  }, [key, stored, takeOther]);
  useEffect(() => {
    const look = () => {
      if (readKey(key) !== seen.current) takeOther();
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === key || event.key === null) look();
    };
    const onShow = () => {
      if (document.visibilityState !== "hidden") look();
    };
    window.addEventListener("storage", onStorage);
    window.addEventListener("pageshow", onShow);
    document.addEventListener("visibilitychange", onShow);
    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("pageshow", onShow);
      document.removeEventListener("visibilitychange", onShow);
    };
  }, [key, takeOther]);

  const commit = useCallback(
    (next: MindSet, after: UndoStep[]) => {
      steps.current = after;
      setRingState(after);
      if (!locked && writeStored(key, next, unreadable ? stored : null)) {
        seen.current = readKey(key);
        setMemory(null);
        writeUndo(key, next, after);
      } else {
        setMemory(next);
      }
    },
    [key, locked, unreadable, stored],
  );

  /**
   * The board a change is made on: the one on screen, unless storage holds
   * another by now. Null when what is there cannot be changed here (a newer
   * build's): it is drawn as locked first.
   */
  const current = useCallback((): MindSet | null => {
    const there = readKey(key);
    if (there !== seen.current) takeOther();
    else if (memory !== null) return memory;
    else if (there === stored) return set;
    const now = parseMind(there);
    if (now.kind === "ok") return refreshed(now.set, data);
    return now.kind === "empty" ? start : null;
  }, [key, memory, stored, set, start, data, takeOther]);

  const dispatch = useCallback(
    (op: MindOp, label: string, via: MindVia, secret = false) => {
      const on = current();
      if (on === null) return false;
      const change = applyOpChange(on, op);
      const next = change.set;
      if (next === on) return false;
      setChangedElsewhere(false);
      commit(next, [...steps.current, { before: on, label, secret }].slice(-UNDO_DEPTH));
      tell({ op: op.type, via, event: change.event });
      return true;
    },
    [current, commit],
  );

  const undo = useCallback(
    (via: MindVia | "button") => {
      // Asked first: a board another tab saved since empties Undo.
      if (current() === null) return null;
      const step = steps.current[steps.current.length - 1];
      if (step === undefined) return null;
      commit(step.before, steps.current.slice(0, -1));
      tell({ op: "undo", via, event: null });
      return { label: step.label, secret: step.secret };
    },
    [current, commit],
  );

  const replace = useCallback(
    (next: MindSet, label: string) => {
      const on = current();
      if (on === null || locked) return false;
      setChangedElsewhere(false);
      commit(refreshed(carryThoughts(on, next), data), [...steps.current, { before: on, label, secret: false }].slice(-UNDO_DEPTH));
      return true;
    },
    [current, commit, locked, data],
  );

  const startOver = useCallback(() => {
    if (!locked) return;
    if (writeStored(key, set, stored, true)) {
      setMemory(null);
      setRingState([]);
      writeUndo(key, null, []);
    }
  }, [key, locked, set, stored]);

  return {
    set,
    locked,
    unreadable,
    dispatch,
    undo,
    undoLabel: ring.length === 0 ? null : ring[ring.length - 1].label,
    undoSecret: ring.length === 0 ? false : ring[ring.length - 1].secret,
    changedElsewhere,
    kept: keptCount(set),
    unsaved: memory !== null && !locked,
    startOver,
    replace,
  };
}

function neverChanges(): () => void {
  return () => {};
}

/**
 * Whether this browser's saved board has been read: false on the server and in
 * the first client render, true straight after. Until then the board on screen
 * is a default one, which does not know what the person made private.
 */
export function useBoardRead(): boolean {
  return useSyncExternalStore(neverChanges, () => true, () => false);
}

/**
 * Whether the board on screen is the person's own, so that it can say what is
 * private: read, and neither a newer build's nor a text that is no board. In
 * those two cases a default board is drawn in its place.
 */
export function useBoardKnown(data: MindScreenData | null): boolean {
  const key = data === null ? MIND_KEY : mindKeyFor(data);
  const read = useCallback(() => readKey(key), [key]);
  const stored = useSyncExternalStore(subscribe, read, serverStored);
  const has = useBoardRead();
  const kind = useMemo(() => parseMind(stored).kind, [stored]);
  return has && (kind === "ok" || kind === "empty");
}

/**
 * The board as the Mind pane would draw it, read only, for a part of the desk
 * that is not the Mind (the calendar in room view). The same store and the
 * same reading as `useMindBoard`, so the server and the first client render
 * agree; a change the Mind could not save (a locked board) is not seen here.
 * Null when the desk has no Mind.
 */
export function useMindSetView(data: MindScreenData | null): MindSet | null {
  const key = data === null ? MIND_KEY : mindKeyFor(data);
  const read = useCallback(() => readKey(key), [key]);
  const stored = useSyncExternalStore(subscribe, read, serverStored);
  return useMemo(() => {
    if (data === null) return null;
    const parsed = parseMind(stored);
    return parsed.kind === "ok" ? refreshed(parsed.set, data) : boardFor(null, data);
  }, [stored, data]);
}
