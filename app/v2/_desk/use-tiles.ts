// The desk's one piece of state: the tile set, and the screen class once the
// browser has said what it is.
//
// THE ENGINE OWNS THE ARRANGEMENT. Every action is one engine call on the set
// (`setCurrent`, `activateTab` then `withArrangement`), and nothing here
// computes, clamps or stores a layout of its own. Later tasks add their actions
// to the same reducer.
//
// THE FIRST RENDER IS THE SERVER'S. The state starts from the server's props
// alone, with no class: the server cannot know the window, so it draws every
// class and lets the stylesheet choose (desk.css). The class is read from
// `matchMedia` in an effect, after hydration, so the browser's first render
// produces exactly the markup the server sent.
//
// UNDO RIDES ALONG. The state also holds the undo ring (tiles/undo.ts): every
// change that went through leaves the arrangement from before it there, and
// `undo` puts the newest one back through the same `withArrangement`.

import { useEffect, useReducer } from "react";

import {
  TILES_MIN_WIDTH,
  WIDE_MIN_WIDTH,
  activateTab,
  addLayout,
  arrangementOf,
  closePane,
  equalize,
  moveLayout,
  movePane,
  moveTab,
  openPane,
  openPanes,
  removeLayout,
  renameLayout,
  resetLayout,
  setCurrent,
  setHidden,
  setRatio,
  toggleMaximize,
  withArrangement,
  type Arrangement,
  type LayoutId,
  type PaneId,
  type ScreenClass,
  type TileSet,
  type Workspace,
  type Zone,
} from "@/app/lib/v2/tiles";
import {
  EMPTY_UNDO,
  cutUndo,
  findUndo,
  forgetLayout,
  isOtherHalf,
  keepUndo,
  peekUndo,
  popUndo,
  pushUndo,
  type UndoKind,
  type UndoRing,
  type UndoStep,
} from "@/app/lib/v2/tiles/undo";

/**
 * The layout an action was worked out on: a divider's split and size, a menu's
 * leaf ids. Split and leaf ids are minted per arrangement, so the same id can
 * name another split or leaf in another layout. An action carrying `layout` is
 * refused when another layout is on screen, which no queued change of layout
 * can race. The class is the action's own `cls`.
 *
 * THE LAYOUT, NOT THE ARRANGEMENT OBJECT. A write from another tab is merged
 * in, and when it draws the same as what is on screen the merge takes the other
 * tab's object; an identity test would refuse a release that is perfectly good
 * on the same layout and class.
 *
 * REQUIRED where an action names a split or a leaf by id (a divider's ratio
 * and evening, a move, a move to another layout); optional where it names
 * only a pane (close and maximize from the header carry none; from the menu
 * they do).
 */
interface WorkedOn {
  layout: LayoutId;
}

/**
 * Every action that changes one arrangement names the class it is for, as
 * `tab` does: the reducer's own `cls` is null until the browser has answered,
 * and an action must never fall on another class than the one it was made on.
 */
export type TilesAction =
  | { type: "class"; cls: ScreenClass }
  | { type: "layout"; id: LayoutId }
  | { type: "replace"; set: TileSet }
  /** Bring a pane to the front of its leaf in the current layout, on that class. */
  | { type: "tab"; cls: ScreenClass; pane: PaneId }
  /** A divider let go, or moved by a key: `setRatio` at the size of the split it divides. */
  | ({ type: "ratio"; cls: ScreenClass; splitId: string; ratio: number; size: number } & WorkedOn)
  /** Both sides of a divider the same: `equalize`. */
  | ({ type: "equalize"; cls: ScreenClass; splitId: string } & WorkedOn)
  | ({ type: "close"; cls: ScreenClass; pane: PaneId } & Partial<WorkedOn>)
  /**
   * Open a pane, placed by the engine on the workspace the browser computed. On
   * the phone there is none to give (its arrangement is one stack, which has no
   * geometry), and null is the engine's own answer for that: the first leaf.
   */
  | { type: "open"; cls: ScreenClass; pane: PaneId; workspace: Workspace | null }
  | ({ type: "maximize"; cls: ScreenClass; pane: PaneId } & Partial<WorkedOn>)
  /** A tab moved along its own stack: the phone's list. */
  | { type: "moveTab"; cls: ScreenClass; pane: PaneId; to: number }
  /** A pane put against a leaf, or made one of its tabs: `movePane`, what a drop and the pane menu do. */
  | ({ type: "move"; cls: ScreenClass; pane: PaneId; leafId: string; zone: Zone } & WorkedOn)
  /**
   * A pane moved to another layout: closed in the layout on screen and opened
   * in that one's arrangement for the same class, on the workspace the browser
   * computed (null on the phone, as for `open`). Both or neither: a pane that
   * cannot be closed here, or is open there already, moves nowhere.
   */
  | ({ type: "sendPane"; cls: ScreenClass; pane: PaneId; to: LayoutId; workspace: Workspace | null } & WorkedOn)
  /**
   * Put back the arrangement from before the last change on this layout and
   * class (undo.ts). `layout` as for the other actions: an undo worked out on
   * a layout that is no longer on screen does nothing.
   */
  | ({ type: "undo"; cls: ScreenClass } & Partial<WorkedOn>)
  | LayoutAction;

/** What changes the desk's list of layouts rather than one arrangement: one engine call each. */
export type LayoutAction =
  /** A layout of the user's, made from another on this class, and opened. */
  | { type: "addLayout"; title: string; from: LayoutId; cls: ScreenClass }
  | { type: "renameLayout"; id: LayoutId; title: string }
  | { type: "removeLayout"; id: LayoutId }
  | { type: "moveLayout"; id: LayoutId; to: number }
  | { type: "hideLayout"; id: LayoutId; hidden: boolean }
  /** One class of a layout put back to its default. */
  | { type: "resetLayout"; id: LayoutId; cls: ScreenClass };

/** The engine call each layout action is. */
function changedSet(set: TileSet, action: LayoutAction): TileSet {
  switch (action.type) {
    case "addLayout":
      return addLayout(set, action.title, action.from, action.cls);
    case "renameLayout":
      return renameLayout(set, action.id, action.title);
    case "removeLayout":
      return removeLayout(set, action.id);
    case "moveLayout":
      return moveLayout(set, action.id, action.to);
    case "hideLayout":
      return setHidden(set, action.id, action.hidden);
    case "resetLayout":
      return resetLayout(set, action.id, action.cls);
  }
}

const LAYOUT_ACTIONS: ReadonlySet<string> = new Set([
  "addLayout",
  "renameLayout",
  "removeLayout",
  "moveLayout",
  "hideLayout",
  "resetLayout",
]);

function isLayoutAction(action: TilesAction): action is LayoutAction {
  return LAYOUT_ACTIONS.has(action.type);
}

/** The engine call each arrangement action is: one each, and nothing else. */
function changed(arrangement: Arrangement, action: TilesAction): Arrangement {
  switch (action.type) {
    case "tab":
      return activateTab(arrangement, action.pane);
    case "ratio":
      return setRatio(arrangement, action.splitId, action.ratio, action.size);
    case "equalize":
      return equalize(arrangement, action.splitId);
    case "close":
      return closePane(arrangement, action.pane);
    case "open":
      return openPane(arrangement, action.pane, action.workspace);
    case "maximize":
      return toggleMaximize(arrangement, action.pane);
    case "moveTab":
      return moveTab(arrangement, action.pane, action.to);
    case "move":
      return movePane(arrangement, action.pane, action.leafId, action.zone);
    default:
      return arrangement;
  }
}

/** A pane closed here and opened in another layout, on one class: two engine calls, kept only when both change. */
function sentSet(set: TileSet, action: Extract<TilesAction, { type: "sendPane" }>): TileSet {
  const here = set.current;
  if (action.layout !== undefined && action.layout !== here) return set;
  if (action.to === here || !set.layouts.some((meta) => meta.id === action.to)) return set;
  const before = arrangementOf(set, here, action.cls);
  const closed = closePane(before, action.pane);
  if (closed === before) return set;
  const there = arrangementOf(set, action.to, action.cls);
  const opened = openPane(there, action.pane, action.workspace);
  if (opened === there) return set;
  return withArrangement(withArrangement(set, here, action.cls, closed), action.to, action.cls, opened);
}

export interface TilesState {
  set: TileSet;
  /** null until the browser has said how wide it is. */
  cls: ScreenClass | null;
  /**
   * What undo can take back, per layout and class. Optional, so a state built
   * as `{ set, cls }` is a state with nothing to undo.
   */
  undo?: UndoRing;
}

/**
 * What a change that went through is called on the Undo control, or null for
 * one that is not a step: bringing a tab forward chooses what to look at and
 * changes no layout, so it is never pushed.
 */
function undoKindOf(action: TilesAction, before: Arrangement, after: Arrangement): UndoKind | null {
  switch (action.type) {
    case "ratio":
      return "resized";
    case "equalize":
      return "evened";
    case "close":
      return "closed";
    case "open":
      return "opened";
    case "maximize":
      return after.maximized === action.pane && before.maximized !== action.pane ? "maximized" : "restored";
    case "moveTab":
      return "reordered";
    case "move":
    case "sendPane":
      return "moved";
    default:
      return null;
  }
}

function stepFor(action: TilesAction, before: Arrangement, after: Arrangement): UndoStep | null {
  const kind = undoKindOf(action, before, after);
  if (kind === null) return null;
  return { before, kind, pane: "pane" in action ? action.pane : null };
}

/** The state with a new set, and the ring it goes with. Unchanged parts come back by reference. */
function withSet(state: TilesState, set: TileSet, undo: UndoRing): TilesState {
  if (set === state.set && undo === ringOf(state)) return state;
  return undo === EMPTY_UNDO && state.undo === undefined ? { ...state, set } : { ...state, set, undo };
}

function ringOf(state: TilesState): UndoRing {
  return state.undo ?? EMPTY_UNDO;
}

/**
 * A set that came from outside the reducer (the saved desk, another tab):
 * every layout and class whose arrangement it changed loses its steps, which
 * were taken on an arrangement that is no longer the one on screen.
 */
function replaced(state: TilesState, set: TileSet): TilesState {
  const ring = keepUndo(ringOf(state), (layout, cls) =>
    set.layouts.some((meta) => meta.id === layout) &&
    state.set.layouts.some((meta) => meta.id === layout) &&
    arrangementOf(set, layout, cls) === arrangementOf(state.set, layout, cls),
  );
  return withSet(state, set, ring);
}

/** Undo on the layout on screen: the newest step's arrangement put back, and the step gone. */
function undone(state: TilesState, action: Extract<TilesAction, { type: "undo" }>): TilesState {
  const layout = state.set.current;
  if (action.layout !== undefined && action.layout !== layout) return state;
  const ring = ringOf(state);
  const step = peekUndo(ring, layout, action.cls);
  if (step === null) return state;
  // A step that would change nothing (the arrangement got back there another
  // way) is dropped all the same, so the next press takes the one before it.
  const set = withArrangement(state.set, layout, action.cls, step.before);
  const rest = popUndo(ring, layout, action.cls);
  if (step.other === undefined) return withSet(state, set, rest);
  const [both, ringAfter] = otherHalfUndone(set, rest, layout, action.cls, step);
  return withSet(state, both, ringAfter);
}

/**
 * The other layout of a move between layouts, put back with this one
 * (undo.ts, "a move to another layout"). Unchanged there since the move: its
 * snapshot, and its half of the step popped. Changed: one engine call on what
 * is there now, the pane taken out (or put back, at the engine's first leaf,
 * as on the phone: an undo carries no workspace), and its half dropped with
 * every newer step there. A layout that is gone has nothing to put back.
 */
function otherHalfUndone(
  set: TileSet,
  ring: UndoRing,
  layout: LayoutId,
  cls: ScreenClass,
  step: UndoStep,
): [TileSet, UndoRing] {
  const other = step.other;
  if (other === undefined || !set.layouts.some((meta) => meta.id === other.layout)) return [set, ring];
  const there = other.layout;
  const half = findUndo(ring, there, cls, (candidate) => isOtherHalf(candidate, step, layout));
  const newest = peekUndo(ring, there, cls);
  const now = arrangementOf(set, there, cls);
  if (now === other.after && newest !== null && isOtherHalf(newest, step, layout)) {
    return [withArrangement(set, there, cls, other.before), popUndo(ring, there, cls)];
  }
  const pane = step.pane;
  let fixed = now;
  if (pane !== null) {
    const wasOpen = openPanes(other.before.tree).includes(pane);
    const isOpen = openPanes(now.tree).includes(pane);
    if (isOpen && !wasOpen) fixed = closePane(now, pane);
    else if (wasOpen && !isOpen) fixed = openPane(now, pane, null);
  }
  return [fixed === now ? set : withArrangement(set, there, cls, fixed), half < 0 ? ring : cutUndo(ring, there, cls, half)];
}

/** The ring after a layout action: a reset is a step back to what it reset, a deleted layout takes its steps. */
function ringAfterLayout(ring: UndoRing, before: TileSet, action: LayoutAction): UndoRing {
  switch (action.type) {
    case "removeLayout":
      return forgetLayout(ring, action.id);
    case "resetLayout":
      return pushUndo(ring, action.id, action.cls, {
        before: arrangementOf(before, action.id, action.cls),
        kind: "reset",
        pane: null,
      });
    default:
      return ring;
  }
}

/**
 * The reducer, pure. An action that changes nothing hands back the same state,
 * so React skips the render, and an engine refusal (a layout the desk does not
 * have, a pane that is not open) is exactly that.
 *
 * Every change that went through pushes the arrangement from before it onto
 * the undo ring of the layout and class it fell on (both layouts, for a pane
 * sent to another); `undo` takes the newest one back.
 */
export function tilesReducer(state: TilesState, action: TilesAction): TilesState {
  switch (action.type) {
    case "class":
      return state.cls === action.cls ? state : { ...state, cls: action.cls };
    case "layout": {
      const set = setCurrent(state.set, action.id);
      return set === state.set ? state : { ...state, set };
    }
    case "replace":
      return action.set === state.set ? state : replaced(state, action.set);
    case "undo":
      return undone(state, action);
    case "sendPane": {
      const set = sentSet(state.set, action);
      if (set === state.set) return state;
      const here = state.set.current;
      // One move, one step on each layout, each naming the other half, so an
      // undo on either takes the whole move back.
      let ring = ringOf(state);
      for (const [layout, otherLayout] of [[here, action.to], [action.to, here]] as const) {
        const before = arrangementOf(state.set, layout, action.cls);
        const step = stepFor(action, before, arrangementOf(set, layout, action.cls));
        if (step === null) continue;
        const other = {
          layout: otherLayout,
          before: arrangementOf(state.set, otherLayout, action.cls),
          after: arrangementOf(set, otherLayout, action.cls),
        };
        ring = pushUndo(ring, layout, action.cls, { ...step, other });
      }
      return withSet(state, set, ring);
    }
    default: {
      if (isLayoutAction(action)) {
        const set = changedSet(state.set, action);
        if (set === state.set) return state;
        return withSet(state, set, ringAfterLayout(ringOf(state), state.set, action));
      }
      const layout = state.set.current;
      // Worked out on another layout (one switched in under it): nothing.
      if ("layout" in action && action.layout !== undefined && action.layout !== layout) return state;
      const before = arrangementOf(state.set, layout, action.cls);
      const after = changed(before, action);
      if (after === before) return state;
      const set = withArrangement(state.set, layout, action.cls, after);
      if (set === state.set) return state;
      const step = stepFor(action, before, after);
      const ring = step === null ? ringOf(state) : pushUndo(ringOf(state), layout, action.cls, step);
      return withSet(state, set, ring);
    }
  }
}

/** The step Undo would take back on the layout and class on screen, or null (nothing to undo, or no class yet). */
export function undoStepOf(state: TilesState): UndoStep | null {
  if (state.cls === null) return null;
  return peekUndo(ringOf(state), state.set.current, state.cls);
}

/** The media queries the stylesheet switches on, from the engine's own thresholds. */
export const TILED_QUERY = `(min-width: ${TILES_MIN_WIDTH}px)`;
export const WIDE_QUERY = `(min-width: ${WIDE_MIN_WIDTH}px)`;

function classOf(wide: boolean, tiled: boolean): ScreenClass {
  if (wide) return "wide";
  return tiled ? "regular" : "compact";
}

/**
 * The class the window is now, read the way the hook reads it, for code that
 * runs before the hook's answer has been rendered (the first effects after
 * hydration). Null in a browser without matchMedia.
 */
export function classNow(): ScreenClass | null {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return null;
  return classOf(window.matchMedia(WIDE_QUERY).matches, window.matchMedia(TILED_QUERY).matches);
}

/**
 * The desk's state. `initial` is used once, for the first render: a later
 * render of the page with other props does not reset what the user did.
 */
export function useTiles(initial: TileSet): {
  set: TileSet;
  /** null until the browser has said how wide it is: the first render is the server's. */
  cls: ScreenClass | null;
  /** What Undo would take back on the layout and class on screen, or null. */
  undo: UndoStep | null;
  dispatch(action: TilesAction): void;
} {
  const [state, dispatch] = useReducer(tilesReducer, initial, (set: TileSet) => ({
    set,
    cls: null,
  }));

  // The browser's answer, and every change of it. A browser without
  // matchMedia keeps no class at all: the stylesheet still draws the right one,
  // and nothing is made inert.
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const wide = window.matchMedia(WIDE_QUERY);
    const tiled = window.matchMedia(TILED_QUERY);
    const read = () => dispatch({ type: "class", cls: classOf(wide.matches, tiled.matches) });
    read();
    wide.addEventListener("change", read);
    tiled.addEventListener("change", read);
    return () => {
      wide.removeEventListener("change", read);
      tiled.removeEventListener("change", read);
    };
  }, []);

  return { set: state.set, cls: state.cls, undo: undoStepOf(state), dispatch };
}

// ------------------------------------------------------------- the address

/** Where the desk lives. */
export const DESK_PATH = "/v2/desk";

/**
 * A layout's address: `/v2/desk?layout=<id>`, carrying the request's `date`
 * when it had a usable one, so the day stays the day that was planned, and the
 * week on screen when the request asked for one the calendar used, so a reload
 * or a new tab shows the week that was showing.
 */
export function deskHref(layout: LayoutId, date: string | null, week: string | null = null): string {
  const params = new URLSearchParams({ layout });
  if (date !== null) params.set("date", date);
  if (week !== null) params.set("week", week);
  return `${DESK_PATH}?${params.toString()}`;
}

/**
 * What every link on the desk carries back (a calendar's week link): the
 * layout on screen now, not the one the page was loaded on, and the date.
 */
export function deskKeep(layout: LayoutId, date: string | null): Readonly<Record<string, string>> {
  return date === null ? { layout } : { layout, date };
}

/**
 * The layout an address asks for, read in the browser on Back and Forward: its
 * `layout` when that is a layout the desk shows, and `fallback` (what the server
 * drew for an address without a usable one) otherwise. A repeated parameter is
 * no one value, so it is read as absent, as the server reads it.
 */
export function layoutAsked(search: string, set: TileSet, fallback: LayoutId): LayoutId {
  const listed = new URLSearchParams(search).getAll("layout");
  const asked = listed.length === 1 ? listed[0] : null;
  if (asked !== null && setCurrent(set, asked).current === asked) return asked;
  return fallback;
}
