"use client";

// What the Mind shares with the rest of the desk: which concern is in focus,
// whether the desk is in room view, and the last sentence the Mind said.
// The calendar dims every block that is not the focused concern's, and room
// view hides private titles everywhere.
//
// THE SPINE'S API IS KEPT AS IT WAS (MindFocus, MindContextValue's focus,
// setFocus, room and setRoom, MindProvider, useMind). The Mind pane lane adds
// two things to it, both additive: `said` and `say`. The desk has one live
// region (announcer.tsx, owned by the desk), and a pane cannot reach it, so
// the Mind says its moves here and whoever mounts the provider hands `said` to
// the Announcer's `desk` prop. Until that is wired, nothing the Mind says is
// read aloud on the desk; the sentence is still made and tested.
//
// ROOM VIEW IS PER DEVICE: saved in this browser's storage under "mb-v2-room",
// read after the first paint (the server cannot know it), written on each
// change. A focus is never saved.
//
// Read anywhere. Outside a provider the hook answers the neutral value (no
// focus, not room view) with setters that do nothing, so a pane drawn alone in
// the gallery, or a calendar chip in a test, never throws for want of one.

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";

import { ROOM_PARAM, roomCookie } from "@/app/lib/v2/view/room";

/** Where room view is kept, per device. */
export const ROOM_STORAGE_KEY = "mb-v2-room";

/** The concern in focus, and the task groups whose blocks it lights. */
export interface MindFocus {
  /** The concern's vault path. */
  path: string;
  /** The groups linked to it: their events stay lit, every other block dims. */
  groups: readonly string[];
  /**
   * The calendars those groups carry, which the calendar keeps lit, and the
   * calendars of every other group, which it dims (calendar-marks.ts). Added
   * in Task G, so the calendar can match a block by data without reading the
   * Mind's data itself. Absent means nothing on the calendar changes.
   */
  calendars?: { lit: readonly string[]; dim: readonly string[] };
  /** The same for the tasks of the day, by task id: the blocks planned for them. */
  tasks?: { lit: readonly string[]; dim: readonly string[] };
}

/**
 * Where a card held on the Mind would be planned if it were let go now: a
 * calendar slot on the day, and the words for it ("Plan for 14:00, 25 min").
 * The calendar draws it; null when no card is over a slot.
 */
export interface PlanDrop {
  date: string;
  /** Minutes after the day's midnight. */
  minute: number;
  minutes: number;
  label: string;
  /** True when letting go changes nothing, and `label` says why. */
  refused: boolean;
}

/** One sentence the Mind said. A new object every time, so the same words twice are read twice. */
export interface MindSaid {
  text: string;
}

export interface MindContextValue {
  /** Null when nothing is in focus. */
  focus: MindFocus | null;
  /** Put a concern in focus, or clear the focus with null. */
  setFocus(focus: MindFocus | null): void;
  /** Room view: type larger, private titles hidden, money hidden. */
  room: boolean;
  setRoom(room: boolean): void;
  /** True while room view is what the address asked for: every address the desk writes keeps asking. */
  roomAsked?: boolean;
  /** The last sentence the Mind said, for the desk's one live region. Null before any. */
  said?: MindSaid | null;
  /** Say one sentence (a move, an undo). Does nothing outside a provider. */
  say?(text: string): void;
  /** A card held over a calendar slot (Task G). */
  planDrop?: PlanDrop | null;
  setPlanDrop?(drop: PlanDrop | null): void;
  /**
   * True inside a provider. A control whose only effect is a setter above
   * (the Mind's Room view switch) is drawn only then, never as a dead button.
   */
  provided?: boolean;
  /**
   * The step the Mind's Undo would take back, for the pane menu in the frame's
   * header ("Undo: moved Short film"). Asked when that menu opens, never
   * watched, so a change on the board draws nothing outside the Mind again.
   */
  undoStep?(): MindUndoStep | null;
  setUndoStep?(step: MindUndoStep | null): void;
}

export interface MindUndoStep {
  /** As the Undo button says it: a private card is not named in room view. */
  label: string;
  run(): void;
}

function ignore(): void {}

/** What the hook answers with no provider above it. Frozen, so nobody writes to it. */
const NEUTRAL: MindContextValue = Object.freeze({
  focus: null,
  setFocus: ignore,
  room: false,
  setRoom: ignore,
  said: null,
  say: ignore,
  planDrop: null,
  setPlanDrop: ignore,
  provided: false,
  undoStep: () => null,
  setUndoStep: ignore,
});

const MindContext = createContext<MindContextValue>(NEUTRAL);

/**
 * The same question as `undoStep`, on a context of its own that never changes:
 * a pane's frame asks it when its menu opens, and is not drawn again each time
 * the Mind speaks or a held card passes over the calendar.
 */
const MindUndoStepContext = createContext<() => MindUndoStep | null>(() => null);

export function useMindUndoStep(): () => MindUndoStep | null {
  return useContext(MindUndoStepContext);
}

/**
 * This device's room view as a tiny external store over storage, as
 * appearance-root.tsx keeps the scheme: the server snapshot is "nothing
 * stored", so hydration agrees with the server, and the stored choice arrives
 * as a store change straight after.
 */
const roomListeners = new Set<() => void>();

function subscribeRoom(listener: () => void): () => void {
  roomListeners.add(listener);
  return () => {
    roomListeners.delete(listener);
  };
}

function readRoom(): string | null {
  try {
    return window.localStorage.getItem(ROOM_STORAGE_KEY);
  } catch {
    return null;
  }
}

function serverRoom(): string | null {
  return null;
}

/** Saves room view. False when storage refused it (private mode, full). */
function writeRoom(room: boolean): boolean {
  try {
    window.localStorage.setItem(ROOM_STORAGE_KEY, room ? "1" : "0");
  } catch {
    return false;
  }
  for (const listener of roomListeners) listener();
  return true;
}

/** The cookie the server paints the first frame from. A browser that refuses it only loses that. */
function copyRoomToCookie(room: boolean): void {
  document.cookie = roomCookie(room, window.location.protocol === "https:");
}

/** Once the switch is pressed the address has had its say: a reload then goes by the device's choice. */
function dropRoomFromAddress(): void {
  const url = new URL(window.location.href);
  if (!url.searchParams.has(ROOM_PARAM)) return;
  url.searchParams.delete(ROOM_PARAM);
  window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
}

/** The provider for a part of the desk: joins the one above it, or is one when it is drawn alone. */
export function MindScope({ children }: { children: ReactNode }) {
  return useMind().provided === true ? <>{children}</> : <MindProvider>{children}</MindProvider>;
}

export function MindProvider({
  initialRoom = false,
  askedRoom = null,
  children,
}: {
  /** Room view as the page starts it, before this device's own choice is read. */
  initialRoom?: boolean;
  /** What the address asked for on this page. Wins over the device's choice, and is not saved. */
  askedRoom?: boolean | null;
  children: ReactNode;
}) {
  const [focus, setFocus] = useState<MindFocus | null>(null);
  // Esc anywhere on the desk, or a press on empty space outside the Mind
  // (the calendar's background included), clears the focus (plan 4.1). A
  // press on a control, a card or a calendar block keeps it.
  useEffect(() => {
    if (focus === null) return undefined;
    function onKey(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      const on = event.target as Element | null;
      if (on?.closest?.("[data-mind-pane], [role='dialog'], input, textarea, select")) return;
      setFocus(null);
    }
    function onClick(event: MouseEvent) {
      const on = event.target as Element | null;
      if (on === null || typeof on.closest !== "function") return;
      if (on.closest("[data-mind-pane], button, a, input, textarea, select, [role='dialog'], .v2-cal-chip, [data-block]")) return;
      setFocus(null);
    }
    window.addEventListener("keydown", onKey);
    window.addEventListener("click", onClick);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("click", onClick);
    };
  }, [focus]);
  const stored = useSyncExternalStore(subscribeRoom, readRoom, serverRoom);
  // When storage refuses a write, room view still changes for this page.
  const [unsaved, setUnsaved] = useState<boolean | null>(askedRoom);
  const [roomAsked, setRoomAsked] = useState(askedRoom === true);
  // Storage is the choice and the cookie its copy: written again on every
  // visit, because a browser may drop a cookie long before it drops storage.
  useEffect(() => {
    if (stored !== null) copyRoomToCookie(stored === "1");
  }, [stored]);
  const [said, setSaid] = useState<MindSaid | null>(null);
  const [planDrop, setPlanDropState] = useState<PlanDrop | null>(null);
  // Called on every pointer move of a drag: an equal drop keeps the old object.
  const setPlanDrop = useCallback((next: PlanDrop | null) => {
    setPlanDropState((old) =>
      old === next ||
      (old !== null &&
        next !== null &&
        old.date === next.date &&
        old.minute === next.minute &&
        old.minutes === next.minutes &&
        old.label === next.label &&
        old.refused === next.refused)
        ? old
        : next,
    );
  }, []);
  const room = unsaved ?? (stored === null ? initialRoom : stored === "1");

  const setRoom = useCallback((next: boolean) => {
    setUnsaved(writeRoom(next) ? null : next);
    copyRoomToCookie(next);
    setRoomAsked(false);
    dropRoomFromAddress();
    // A sentence said before room view may name a private card: it goes.
    if (next) setSaid(null);
  }, []);
  const say = useCallback((text: string) => setSaid({ text }), []);
  const step = useRef<MindUndoStep | null>(null);
  const undoStep = useCallback(() => step.current, []);
  const setUndoStep = useCallback((next: MindUndoStep | null) => {
    step.current = next;
  }, []);

  const value = useMemo<MindContextValue>(
    () => ({ focus, setFocus, room, setRoom, roomAsked, said, say, planDrop, setPlanDrop, provided: true, undoStep, setUndoStep }),
    [focus, room, setRoom, roomAsked, said, say, planDrop, setPlanDrop, undoStep, setUndoStep],
  );
  return (
    <MindUndoStepContext.Provider value={undoStep}>
      <MindContext.Provider value={value}>{children}</MindContext.Provider>
    </MindUndoStepContext.Provider>
  );
}

/** The focus and room view. The neutral value when there is no provider. */
export function useMind(): MindContextValue {
  return useContext(MindContext);
}
