// The desk's undo: the last twenty arrangements of each layout on each screen
// class, as they were just before a change.
//
// A STEP IS A SNAPSHOT, NOT AN INVERSE. Every engine call is pure and shares
// what it did not change, so the arrangement from before a change is a whole,
// valid arrangement that costs one reference to keep. Undo puts it back with
// `withArrangement`, the same call every change goes through. Nothing has to
// know how to reverse a move, a close or a divider drag, and nothing can get
// the reversal wrong.
//
// PER LAYOUT AND CLASS. A change on the wide screen is undone on the wide
// screen; the phone's list of panes has its own steps. Switching layouts does
// not lose them, and a layout that is deleted takes its steps with it (an id
// can be minted again for a new layout, which must not inherit them).
//
// A RING OF TWENTY. The oldest step falls off the end. Steps never time out.
//
// EVERY CHANGE IS ONE STEP, a divider nudged by a key included: each press is
// a change the person saw happen, so each is one press of Undo to take back.
//
// A MOVE TO ANOTHER LAYOUT IS ONE STEP IN TWO PLACES. It changes two
// arrangements, so it leaves a step on each layout, and each step names the
// other half (`other`). Undo on either layout takes the whole move back: this
// layout's snapshot goes back, and the other layout is put back too, by its
// snapshot when nothing has changed there since, or else by the one engine
// call that takes the pane out of it (or puts it back), so what was done there
// since survives. In that second case the other half and every step newer than
// it on that layout are dropped: they were taken on arrangements that held the
// pane where it no longer is, and putting one of them back would show the pane
// in two layouts again.
//
// Pure. No DOM, no storage, no clock.

import { PANES } from "./catalog";
import type { Arrangement, LayoutId, PaneId, ScreenClass } from "./types";

/** How many steps each layout keeps on each class. */
export const UNDO_DEPTH = 20;

/** What a step undoes, in the words the Layout menu shows. */
export type UndoKind =
  | "moved"
  | "closed"
  | "opened"
  | "resized"
  | "evened"
  | "maximized"
  | "restored"
  | "reordered"
  | "reset";

export interface UndoStep {
  /** The arrangement as it was before the change. */
  readonly before: Arrangement;
  readonly kind: UndoKind;
  /** The pane the change was about, or null (a divider, a reset). */
  readonly pane: PaneId | null;
  /**
   * For a pane moved to another layout: the other layout the same move
   * changed, its arrangement before and just after the move. Absent on every
   * other step.
   */
  readonly other?: UndoOther;
}

/** The other half of a move between layouts. */
export interface UndoOther {
  readonly layout: LayoutId;
  readonly before: Arrangement;
  readonly after: Arrangement;
}

/**
 * Whether `step`, on its layout, is the other half of `of`, a step on `layout`:
 * it names that layout, and its other snapshot is the very one `of` keeps.
 */
export function isOtherHalf(step: UndoStep, of: UndoStep, layout: LayoutId): boolean {
  return step.other !== undefined && step.other.layout === layout && step.other.before === of.before;
}

/** The steps of every layout, per class, oldest first. */
export interface UndoRing {
  readonly steps: Readonly<Record<LayoutId, Readonly<Partial<Record<ScreenClass, readonly UndoStep[]>>>>>;
}

export const EMPTY_UNDO: UndoRing = Object.freeze({ steps: Object.freeze({}) });

function own(value: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(value, key);
}

function stepsOf(ring: UndoRing, layout: LayoutId, cls: ScreenClass): readonly UndoStep[] {
  if (!own(ring.steps, layout)) return [];
  const classes = ring.steps[layout];
  return own(classes, cls) ? (classes[cls] ?? []) : [];
}

function withSteps(ring: UndoRing, layout: LayoutId, cls: ScreenClass, steps: readonly UndoStep[]): UndoRing {
  const held = own(ring.steps, layout) ? ring.steps[layout] : {};
  const classes: Partial<Record<ScreenClass, readonly UndoStep[]>> = {};
  for (const [other, kept] of Object.entries(held) as Array<[ScreenClass, readonly UndoStep[]]>) {
    if (other !== cls && kept.length > 0) classes[other] = kept;
  }
  if (steps.length > 0) classes[cls] = steps;
  const rest = Object.fromEntries(Object.entries(ring.steps).filter(([id]) => id !== layout));
  if (Object.keys(classes).length === 0) {
    return Object.keys(rest).length === 0 ? EMPTY_UNDO : { steps: rest };
  }
  return { steps: { ...rest, [layout]: classes } };
}

/** The ring with one more step, the oldest dropped past `UNDO_DEPTH`. */
export function pushUndo(ring: UndoRing, layout: LayoutId, cls: ScreenClass, step: UndoStep): UndoRing {
  const next = [...stepsOf(ring, layout, cls), step];
  return withSteps(ring, layout, cls, next.length > UNDO_DEPTH ? next.slice(next.length - UNDO_DEPTH) : next);
}

/** The step undo would take back on this layout and class, or null. */
export function peekUndo(ring: UndoRing, layout: LayoutId, cls: ScreenClass): UndoStep | null {
  const steps = stepsOf(ring, layout, cls);
  return steps[steps.length - 1] ?? null;
}

/** The ring without the newest step of this layout and class; the same ring when there is none. */
export function popUndo(ring: UndoRing, layout: LayoutId, cls: ScreenClass): UndoRing {
  const steps = stepsOf(ring, layout, cls);
  if (steps.length === 0) return ring;
  return withSteps(ring, layout, cls, steps.slice(0, -1));
}

/**
 * Where on this layout and class the oldest step `match` accepts sits, oldest
 * first, or -1 when none does.
 */
export function findUndo(
  ring: UndoRing,
  layout: LayoutId,
  cls: ScreenClass,
  match: (step: UndoStep) => boolean,
): number {
  return stepsOf(ring, layout, cls).findIndex(match);
}

/** The ring with only the steps of this layout and class older than `from`. */
export function cutUndo(ring: UndoRing, layout: LayoutId, cls: ScreenClass, from: number): UndoRing {
  const steps = stepsOf(ring, layout, cls);
  if (from < 0 || from >= steps.length) return ring;
  return withSteps(ring, layout, cls, steps.slice(0, from));
}

/** How many steps this layout and class can take back. */
export function undoDepth(ring: UndoRing, layout: LayoutId, cls: ScreenClass): number {
  return stepsOf(ring, layout, cls).length;
}

/**
 * The ring without one layout's steps on any class, and with no step left
 * naming it as the other half of a move: its id can be minted again for a new
 * layout, which never had that move.
 */
export function forgetLayout(ring: UndoRing, layout: LayoutId): UndoRing {
  let changed = false;
  const rest: Record<LayoutId, Partial<Record<ScreenClass, readonly UndoStep[]>>> = {};
  for (const [id, classes] of Object.entries(ring.steps)) {
    if (id === layout) {
      changed = true;
      continue;
    }
    const kept: Partial<Record<ScreenClass, readonly UndoStep[]>> = {};
    for (const [cls, steps] of Object.entries(classes) as Array<[ScreenClass, readonly UndoStep[]]>) {
      if (!steps.some((step) => step.other?.layout === layout)) {
        kept[cls] = steps;
        continue;
      }
      changed = true;
      kept[cls] = steps.map((step) => {
        return step.other?.layout === layout ? { before: step.before, kind: step.kind, pane: step.pane } : step;
      });
    }
    rest[id] = kept;
  }
  if (!changed) return ring;
  return Object.keys(rest).length === 0 ? EMPTY_UNDO : { steps: rest };
}

/**
 * The ring with only the steps `keep` says still apply. Used when the desk is
 * replaced from outside (the saved desk loading, another tab's change): a step
 * from before that change would put back an arrangement the other tab had
 * already moved on from, so a layout and class that changed loses its steps.
 */
export function keepUndo(ring: UndoRing, keep: (layout: LayoutId, cls: ScreenClass) => boolean): UndoRing {
  let next = ring;
  for (const [layout, classes] of Object.entries(ring.steps)) {
    for (const cls of Object.keys(classes) as ScreenClass[]) {
      if (!keep(layout, cls)) next = withSteps(next, layout, cls, []);
    }
  }
  return next;
}

// ------------------------------------------------------------------ words

const VERBS: Record<UndoKind, string> = {
  moved: "moved",
  closed: "closed",
  opened: "opened",
  resized: "resized",
  evened: "evened out",
  maximized: "maximized",
  restored: "restored",
  reordered: "reordered",
  reset: "reset",
};

function paneTitle(pane: PaneId): string {
  return PANES.find((spec) => spec.id === pane)?.title ?? pane;
}

/** What the step did, as a phrase: "moved Calendar", "resized panes", "reset the layout". */
export function undoPhrase(step: UndoStep): string {
  const verb = VERBS[step.kind];
  if (step.pane !== null) return `${verb} ${paneTitle(step.pane)}`;
  if (step.kind === "reset") return `${verb} the layout`;
  return `${verb} panes`;
}

/** The Undo control's own words: "Undo: moved Calendar". */
export function undoLabel(step: UndoStep): string {
  return `Undo: ${undoPhrase(step)}`;
}

/** What the live region says once it is undone: "Undone: moved Calendar." */
export function undoneSentence(step: UndoStep): string {
  return `Undone: ${undoPhrase(step)}.`;
}
