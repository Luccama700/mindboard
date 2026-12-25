"use client";

// Dragging on the Mind, one hook for every pointer: mouse, pen and touch, all
// through Pointer Events.
//
// - Mouse and pen pick a card up after it has moved 4 px.
// - Touch picks it up after a 450 ms press; 8 px of movement before then is a
//   scroll, and the press is let go.
// - While a drag is live, what is under the pointer is found with
//   `document.elementFromPoint` (the dragged card lets pointer events through,
//   see mind.css), and read off data attributes: a card (`data-mind-card`) or
//   a region (`data-mind-region`). Outside the Mind (Task G): a calendar day
//   that takes a plan (`data-plan-date`, with the minutes its box spans in
//   `data-plan-from` and `data-plan-to`), or the frame of a pane whose drop
//   is refused until a later stage (Did not fit, Done lately). Over the middle of a card for 300 ms, the
//   drop becomes a pile; nearer an edge it is an insertion before or after it.
// - Touch, moved to the left before the press is long enough, is a swipe: the
//   card follows the finger, and past SWIPE_PX letting go mutes it (the pane
//   does that, with Undo beside the words). A card gives the browser up and
//   down only (`touch-action: pan-y`), so the swipe is never taken as a pan.
// - A point beside the regions (the gap between two, the bar that covers the
//   first one) means the nearest region, so a finger resting there after the
//   list scrolled does not drop the card nowhere.
// - Esc and pointercancel cancel, and so does a mouse that comes back with no
//   button down (let go in another window). A drag that ended swallows the
//   click that follows it, so a drop is never also a tap.
// - A finger's drag holds the page still itself. The browser settles a touch's
//   touch-action when the finger lands, before the long press has lifted
//   anything, so the first move after the lift would start a pan, and the pan
//   cancels the pointer (pointercancel) and drops the card where it was. A
//   non-passive touchmove listener cancels the pan while a drag is live, and
//   the long press never opens the context menu.
//
// This hook only says what letting go would do. The pane turns a drop into an
// op, so a drag, the menu and the keyboard all end in the same dispatch.

import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";

import type { CardRef } from "@/app/lib/v2/mind/types";

import { edgeScroll, scrollingParent, type EdgeScroll } from "./edge-scroll";
import { letClicksThrough, swallowNextClick } from "./swallow-click";

export { EDGE_PX } from "./edge-scroll";

export const DRAG_SLOP_PX = 4;
export const LONG_PRESS_MS = 450;
export const LONG_PRESS_SLOP_PX = 8;
export const PILE_HOLD_MS = 300;
/** How far left a card is swiped before letting go mutes it. */
export const SWIPE_PX = 96;
/** How far from a region a point still means that region. */
const NEAR_REGION_PX = 96;

export type DragSource = { kind: "card"; id: string } | { kind: "tray"; ref: CardRef; key: string };

export type DropTarget =
  | { kind: "card"; id: string; place: "before" | "after" | "pile"; axis?: FlowAxis }
  | { kind: "region"; id: string }
  /** Over the dragged card's own place: letting go puts it back, and nothing changes. */
  | { kind: "stay" }
  /** A calendar day, at the minute under the pointer (not yet snapped). */
  | { kind: "slot"; date: string; minute: number; fromMinute: number; toMinute: number }
  /** A pane that will take a drop in a later stage, and says so. */
  | { kind: "later"; pane: "not-today" | "done" | "day" };

/** The panes whose drops are refused until stage 4 (plan 4.3). */
const LATER_PANES = new Set(["not-today", "done"]);

export interface LiveDrag {
  source: DragSource;
  pointerType: string;
  /** How far the pointer has gone since the press, for the lifted card. */
  dx: number;
  dy: number;
  /** Where the pointer is now, in the viewport, for the copy that follows it. */
  x: number;
  y: number;
  target: DropTarget | null;
}

/** A card following a finger to the left. */
export interface LiveSwipe {
  id: string;
  /** How far left it is, in px (0 or less). */
  dx: number;
  /** Far enough that letting go mutes it. */
  ready: boolean;
}

interface Press {
  source: DragSource;
  pointerId: number;
  pointerType: string;
  x: number;
  y: number;
  timer: ReturnType<typeof setTimeout> | null;
  live: boolean;
  /** A button was down when it was last seen: a mouse without one has let go. */
  down: boolean;
  /** The finger is swiping the card to the left. */
  swiping: boolean;
  scroll: EdgeScroll | null;
  /** What was pressed, for the list it is in. */
  on: Element;
}

function sameTarget(a: DropTarget | null, b: DropTarget | null): boolean {
  if (a === null || b === null) return a === b;
  if (a.kind !== b.kind) return false;
  if (a.kind === "slot") {
    const other = b as typeof a;
    return a.date === other.date && a.minute === other.minute;
  }
  if (a.kind === "later") return a.pane === (b as typeof a).pane;
  if (a.kind === "stay") return true;
  if (a.id !== (b as { id: string }).id) return false;
  return a.kind === "region" || a.place === (b as { place: string }).place;
}

function sourceId(source: DragSource): string {
  return source.kind === "card" ? source.id : source.key;
}

/** The way a list of cards runs: across (a row of columns) or down (one column). */
export type FlowAxis = "x" | "y";

/**
 * Which way a card list runs, from the list itself: a grid of more than one
 * column runs across, so before and after are left and right; one column runs
 * down. Never guessed from a card's own shape (a wide card in a row of wide
 * cards still sits beside its neighbours).
 */
export function flowAxisOf(list: Element | null): FlowAxis {
  if (list === null || typeof window === "undefined" || typeof window.getComputedStyle !== "function") return "y";
  const columns = window.getComputedStyle(list).gridTemplateColumns.trim();
  if (columns === "" || columns === "none") return "y";
  return columns.split(/\s+/).length > 1 ? "x" : "y";
}

/** Where a point falls on a card along an axis, as a share from 0 (start) to 1 (end). */
function shareOn(rect: DOMRect, axis: FlowAxis, x: number, y: number): number {
  const lo = axis === "x" ? rect.left : rect.top;
  const size = axis === "x" ? rect.width : rect.height;
  const at = axis === "x" ? x : y;
  return size > 0 ? Math.min(1, Math.max(0, (at - lo) / size)) : 0.5;
}

/** How far a point is from a box (0 inside it). */
function distanceTo(rect: DOMRect, x: number, y: number): number {
  const dx = x < rect.left ? rect.left - x : x > rect.right ? x - rect.right : 0;
  const dy = y < rect.top ? rect.top - y : y > rect.bottom ? y - rect.bottom : 0;
  return Math.hypot(dx, dy);
}

/**
 * What is under a point, as a drop target. `self` is the dragged card, never a
 * target. Inside a region's list of cards, a point between two cards (the gap)
 * or over the dragged card's own place goes to the nearest card, so a drop
 * there lands where the line was drawn; nearest to the dragged card itself is
 * "put back", and nothing changes.
 */
function hitTest(x: number, y: number, self: string): { target: DropTarget | null; middle: boolean } {
  const hit = typeof document.elementFromPoint === "function" ? document.elementFromPoint(x, y) : null;
  if (!(hit instanceof Element)) return { target: null, middle: false };
  const card = hit.closest<HTMLElement>("[data-mind-card]");
  if (card !== null && card.dataset.mindCard !== self) {
    const id = card.dataset.mindCard as string;
    const axis = flowAxisOf(card.parentElement);
    const share = shareOn(card.getBoundingClientRect(), axis, x, y);
    const middle = share > 0.25 && share < 0.75;
    return { target: { kind: "card", id, place: share < 0.5 ? "before" : "after", axis }, middle };
  }
  const region = hit.closest<HTMLElement>("[data-mind-region]");
  if (region !== null) {
    const list = region.querySelector<HTMLElement>(":scope > ol.v2-mind-cards");
    const box = list?.getBoundingClientRect();
    if (list && box && box.width > 0 && box.height > 0 && distanceTo(box, x, y) === 0) {
      const axis = flowAxisOf(list);
      let best: { el: HTMLElement; far: number } | null = null;
      for (const el of list.querySelectorAll<HTMLElement>(":scope > [data-mind-card]")) {
        const far = distanceTo(el.getBoundingClientRect(), x, y);
        if (best === null || far < best.far) best = { el, far };
      }
      if (best !== null) {
        const id = best.el.dataset.mindCard as string;
        if (id === self) return { target: { kind: "stay" }, middle: false };
        const share = shareOn(best.el.getBoundingClientRect(), axis, x, y);
        return { target: { kind: "card", id, place: share < 0.5 ? "before" : "after", axis }, middle: false };
      }
    }
    return { target: { kind: "region", id: region.dataset.mindRegion as string }, middle: false };
  }
  const day = hit.closest<HTMLElement>("[data-plan-date]");
  if (day !== null) {
    const fromMinute = Number(day.dataset.planFrom);
    const toMinute = Number(day.dataset.planTo);
    const rect = day.getBoundingClientRect();
    if (Number.isFinite(fromMinute) && Number.isFinite(toMinute) && toMinute > fromMinute) {
      const share = rect.height > 0 ? Math.min(1, Math.max(0, (y - rect.top) / rect.height)) : 0;
      const minute = fromMinute + share * (toMinute - fromMinute);
      return {
        target: { kind: "slot", date: day.dataset.planDate as string, minute, fromMinute, toMinute },
        middle: false,
      };
    }
  }
  if (hit.closest("[data-plan-later]") !== null) return { target: { kind: "later", pane: "day" }, middle: false };
  const frame = hit.closest<HTMLElement>("section.v2-frame[data-pane]");
  const pane = frame?.dataset.pane;
  if (pane !== undefined && LATER_PANES.has(pane)) {
    return { target: { kind: "later", pane: pane as "not-today" | "done" }, middle: false };
  }
  // Between two regions, or on the Mind's bar over one: the nearest region.
  // Never from the tray or a sheet, which are places of their own.
  const mind = hit.closest("[data-mind-pane]");
  if (mind !== null && hit.closest(".v2-mind-tray, [role='dialog']") === null) {
    let best: { id: string; far: number } | null = null;
    for (const el of mind.querySelectorAll<HTMLElement>("[data-mind-region]")) {
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;
      const far = distanceTo(rect, x, y);
      if (far <= NEAR_REGION_PX && (best === null || far < best.far)) best = { id: el.dataset.mindRegion as string, far };
    }
    if (best !== null) return { target: { kind: "region", id: best.id }, middle: false };
  }
  return { target: null, middle: false };
}

/**
 * `onDrop` is told what a drop would do; a drop nowhere is a "stay", so the
 * pane can say it was put back. `onSwipe`, when given, turns swiping on.
 */
export function useCardDrag(
  onDrop: (source: DragSource, target: DropTarget) => void,
  onSwipe?: (card: string) => void,
) {
  const [drag, setDragState] = useState<LiveDrag | null>(null);
  // The live drag as the window listeners see it, kept in step with the state.
  const dragRef = useRef<LiveDrag | null>(null);
  const setDrag = useCallback((next: LiveDrag | null | ((old: LiveDrag | null) => LiveDrag | null)) => {
    const value = typeof next === "function" ? next(dragRef.current) : next;
    dragRef.current = value;
    setDragState(value);
  }, []);
  const [swipe, setSwipe] = useState<LiveSwipe | null>(null);
  const press = useRef<Press | null>(null);
  const pile = useRef<{ id: string; timer: ReturnType<typeof setTimeout> | null } | null>(null);
  /** The pointer whose move Esc ended while it was still down: its click is no tap either. */
  const escaped = useRef<number | null>(null);
  const dropRef = useRef(onDrop);
  const swipeRef = useRef(onSwipe);
  useEffect(() => {
    dropRef.current = onDrop;
    swipeRef.current = onSwipe;
  }, [onDrop, onSwipe]);

  const clearPile = () => {
    if (pile.current?.timer) clearTimeout(pile.current.timer);
    pile.current = null;
  };

  const end = useCallback(() => {
    const current = press.current;
    current?.scroll?.stop();
    if (current?.timer) clearTimeout(current.timer);
    press.current = null;
    clearPile();
    setDrag(null);
    setSwipe(null);
  }, [setDrag]);

  const lift = useCallback((current: Press) => {
    current.live = true;
    setDrag({
      source: current.source,
      pointerType: current.pointerType,
      dx: 0,
      dy: 0,
      x: current.x,
      y: current.y,
      target: null,
    });
  }, [setDrag]);

  useEffect(() => {
    /** What is under the pointer now, as the live drag's target. */
    function aim(current: Press, x: number, y: number, holdPile: boolean) {
      const dx = x - current.x;
      const dy = y - current.y;
      const { target, middle } = hitTest(x, y, sourceId(current.source));
      let next = target;
      if (target?.kind === "card" && middle && holdPile) {
        if (pile.current?.id === target.id) {
          // Already held there: a timer is running or has made it a pile.
          next = pile.current.timer === null ? { ...target, place: "pile" } : target;
        } else {
          clearPile();
          const id = target.id;
          const timer = setTimeout(() => {
            if (pile.current?.id !== id) return;
            pile.current = { id, timer: null };
            setDrag((old) =>
              old === null ? old : { ...old, target: { kind: "card", id, place: "pile" } },
            );
          }, PILE_HOLD_MS);
          pile.current = { id, timer };
        }
      } else {
        clearPile();
      }
      setDrag((old) =>
        old === null
          ? old
          : old.dx === dx && old.dy === dy && sameTarget(old.target, next)
            ? old
            : { ...old, dx, dy, x, y, target: next },
      );
    }
    function onMove(event: PointerEvent) {
      const current = press.current;
      if (current === null || event.pointerId !== current.pointerId) return;
      if (current.pointerType === "mouse" && current.down && event.buttons === 0) {
        end();
        return;
      }
      current.down = event.buttons !== 0;
      const dx = event.clientX - current.x;
      const dy = event.clientY - current.y;
      const far = Math.hypot(dx, dy);
      if (current.swiping) {
        const left = Math.min(0, dx);
        setSwipe({ id: sourceId(current.source), dx: left, ready: left <= -SWIPE_PX });
        return;
      }
      if (!current.live) {
        if (current.pointerType === "touch") {
          if (far <= LONG_PRESS_SLOP_PX) return;
          if (swipeRef.current !== undefined && current.source.kind === "card" && dx < 0 && -dx > 2 * Math.abs(dy)) {
            if (current.timer) clearTimeout(current.timer);
            current.timer = null;
            current.swiping = true;
            setSwipe({ id: current.source.id, dx, ready: dx <= -SWIPE_PX });
            return;
          }
          // Any other touch that travels before the long press is a scroll.
          end();
          return;
        }
        if (far < DRAG_SLOP_PX) return;
        lift(current);
      }
      // Near an edge the list scrolls under the held card. While it does nothing
      // piles: a finger resting at the edge is aiming past the card under it.
      current.scroll ??= edgeScroll(scrollingParent(current.on), (x, y) => {
        if (press.current === current && current.live) aim(current, x, y, false);
      });
      const atEdge = current.scroll.at(event.clientX, event.clientY);
      aim(current, event.clientX, event.clientY, !atEdge);
    }
    function onUp(event: PointerEvent) {
      if (escaped.current === event.pointerId) {
        escaped.current = null;
        swallowNextClick();
      }
      const current = press.current;
      if (current === null || event.pointerId !== current.pointerId) return;
      const live = current.live ? dragRef.current : null;
      const swiped = current.swiping && event.clientX - current.x <= -SWIPE_PX;
      end();
      if (current.live || current.swiping) swallowNextClick();
      if (live !== null) dropRef.current(live.source, live.target ?? { kind: "stay" });
      if (swiped && current.source.kind === "card") swipeRef.current?.(current.source.id);
    }
    function onCancel(event: PointerEvent) {
      if (escaped.current === event.pointerId) escaped.current = null;
      if (press.current !== null && event.pointerId === press.current.pointerId) end();
    }
    // Heard before the board and the page: this Esc ends the move, not the focus or a menu.
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape" && (press.current?.live || press.current?.swiping)) {
        event.preventDefault();
        event.stopPropagation();
        escaped.current = press.current.pointerId;
        end();
      }
    }
    function onTouchMove(event: TouchEvent) {
      if ((press.current?.live || press.current?.swiping) && event.cancelable) event.preventDefault();
    }
    function onContextMenu(event: Event) {
      if (press.current?.pointerType === "touch") event.preventDefault();
    }
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("touchmove", onTouchMove, { passive: false });
    window.addEventListener("contextmenu", onContextMenu);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("touchmove", onTouchMove);
      window.removeEventListener("contextmenu", onContextMenu);
    };
  }, [end, lift, setDrag]);

  useEffect(
    () => () => {
      end();
      letClicksThrough();
    },
    [end],
  );

  /** Props for anything that can be picked up. */
  const sourceProps = useCallback(
    (source: DragSource) => ({
      onPointerDown(event: ReactPointerEvent<HTMLElement>) {
        if (event.button !== 0 && event.pointerType === "mouse") return;
        // A press on a button inside the card (its menu) is that button's.
        if ((event.target as Element).closest("button, input, [data-mind-nodrag]")) return;
        if (press.current !== null) return;
        escaped.current = null;
        letClicksThrough();
        const current: Press = {
          source,
          pointerId: event.pointerId,
          pointerType: event.pointerType || "mouse",
          x: event.clientX,
          y: event.clientY,
          timer: null,
          live: false,
          down: event.buttons !== 0,
          swiping: false,
          scroll: null,
          on: event.currentTarget,
        };
        if (current.pointerType === "touch") {
          current.timer = setTimeout(() => {
            current.timer = null;
            if (press.current === current) lift(current);
          }, LONG_PRESS_MS);
        }
        press.current = current;
      },
    }),
    [lift],
  );

  return { drag, swipe, sourceProps, cancel: end };
}
