// Dragging a region by its header, and its width by its corner, with a mouse, a
// pen or a finger.
//
// - A mouse or a pen picks a region up after 4 px, a finger after the same
//   450 ms press a card takes (use-card-drag.ts); before that it is a scroll.
//   The corner has nothing else to be, so a finger takes it at once.
// - On the wide grid a region goes to a column and a row. What it lands on
//   gives way downwards (store.ts `placeRegion`). Stacked (a narrow pane, the
//   phone) it goes to a place in the reading order.
// - The corner changes the width only, to one of the grid's widths that fit
//   from the region's own column. The height is its cards'.
// - Nothing moves until it is let go: an outline shows where it will land, so
//   what is under the pointer never runs away from it. The board is measured
//   again on every move, so a list that scrolled under the drag is read right.
// - Esc, pointercancel and a mouse that comes back with no button down cancel,
//   and the click that follows a drop is no tap, as for a card.
//
// This hook only says where letting go would put it. The pane makes the op, the
// same one the region menu makes (WCAG 2.5.7: nothing here is drag only).

import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";

import type { Region, RegionCols } from "@/app/lib/v2/mind/types";

import { edgeScroll, scrollingParent, type EdgeScroll } from "./edge-scroll";
import { letClicksThrough, swallowNextClick } from "./swallow-click";
import { DRAG_SLOP_PX, LONG_PRESS_MS, LONG_PRESS_SLOP_PX } from "./use-card-drag";
import { REGION_COLS } from "./engine";

export type RegionDragMode = "move" | "size";

export type RegionTarget =
  /** A cell of the wide grid, as the board is stored (`row` past the last is a new row). */
  | { kind: "cell"; col: number; row: number }
  /** A place in the reading order, from 0, the moving region left out. */
  | { kind: "order"; index: number }
  | { kind: "cols"; cols: RegionCols };

/** Where the outline is drawn, in px from the grid's own corner. */
export interface RegionOutline {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface LiveRegionDrag {
  region: string;
  mode: RegionDragMode;
  pointerType: string;
  x: number;
  y: number;
  /** Null where letting go changes nothing. */
  target: RegionTarget | null;
  outline: RegionOutline | null;
}

/** One region as it is drawn, in px from the grid's own corner. */
export interface RegionBox {
  region: Region;
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface GridShape {
  /** Regions are stacked in one column (a narrow pane), not on the 12 columns. */
  stacked: boolean;
  width: number;
  /** In reading order. */
  boxes: RegionBox[];
}

/** The space between two regions (mind.css, the grid's gap). */
const GAP = 12;
const NEW_ROW = 40;

/** Where a region held at a point would land. `grab` is how far into the region it was picked up. */
export function regionMoveAt(
  grid: GridShape,
  id: string,
  x: number,
  y: number,
  grab: number,
): { target: RegionTarget | null; outline: RegionOutline } | null {
  const own = grid.boxes.find((box) => box.region.id === id);
  if (own === undefined) return null;
  if (grid.stacked) {
    const others = grid.boxes.filter((box) => box !== own);
    let index = others.findIndex((box) => y < box.top + box.height / 2);
    if (index === -1) index = others.length;
    const next = others[index];
    const last = others[others.length - 1];
    const line = next !== undefined ? next.top - GAP / 2 : last === undefined ? own.top : last.top + last.height + GAP / 2;
    return {
      target: index === grid.boxes.indexOf(own) ? null : { kind: "order", index },
      outline: { left: 0, top: Math.max(0, line - 2), width: grid.width, height: 4 },
    };
  }
  const cols = own.region.cols;
  // A column and the gap after it.
  const step = (grid.width + GAP) / 12;
  const col = Math.max(1, Math.min(13 - cols, Math.round((x - grab) / step) + 1));
  const rows = new Map<number, { top: number; bottom: number }>();
  for (const box of grid.boxes) {
    const row = rows.get(box.region.row);
    const bottom = box.top + box.height;
    if (row === undefined) rows.set(box.region.row, { top: box.top, bottom });
    else rows.set(box.region.row, { top: Math.min(row.top, box.top), bottom: Math.max(row.bottom, bottom) });
  }
  const ordered = [...rows].sort((a, b) => a[0] - b[0]);
  const [lastRow, lastSpan] = ordered[ordered.length - 1];
  let row = lastRow + 1;
  let top = lastSpan.bottom + GAP;
  let height = NEW_ROW;
  for (const [number, span] of ordered) {
    if (y > span.bottom + GAP / 2) continue;
    row = number;
    top = span.top;
    height = Math.min(own.height, span.bottom - span.top);
    break;
  }
  // Alone on the last row, past it is where it already is.
  if (row === lastRow + 1 && own.region.row === lastRow && grid.boxes.filter((box) => box.region.row === lastRow).length === 1) {
    row = lastRow;
    top = own.top;
    height = own.height;
  }
  const same = col === own.region.col && row === own.region.row;
  return {
    target: same ? null : { kind: "cell", col, row },
    outline: { left: (col - 1) * step, top, width: cols * step - GAP, height },
  };
}

/** The width a region would take with its right edge at `x`. */
export function regionSizeAt(
  grid: GridShape,
  id: string,
  x: number,
): { target: RegionTarget | null; outline: RegionOutline } | null {
  const own = grid.boxes.find((box) => box.region.id === id);
  if (own === undefined || grid.stacked) return null;
  const step = (grid.width + GAP) / 12;
  const wanted = (x - own.left + GAP) / step;
  const fits = REGION_COLS.filter((cols) => own.region.col + cols - 1 <= 12);
  let cols = own.region.cols;
  for (const each of fits) if (Math.abs(each - wanted) < Math.abs(cols - wanted)) cols = each;
  return {
    target: cols === own.region.cols ? null : { kind: "cols", cols },
    outline: { left: own.left, top: own.top, width: cols * step - GAP, height: own.height },
  };
}

interface Press {
  region: string;
  mode: RegionDragMode;
  pointerId: number;
  pointerType: string;
  x: number;
  y: number;
  /** How far into the region, and past its right edge, the press was. */
  grab: number;
  over: number;
  grid: HTMLElement;
  timer: ReturnType<typeof setTimeout> | null;
  live: boolean;
  /** A button was down when it was last seen. */
  down: boolean;
  scroll: EdgeScroll | null;
}

/** The grid as it is on screen now. */
function readGrid(grid: HTMLElement, regions: readonly Region[]): GridShape & { left: number; top: number } {
  const at = grid.getBoundingClientRect();
  const boxes: RegionBox[] = [];
  for (const el of grid.querySelectorAll<HTMLElement>(":scope > [data-mind-region]")) {
    const region = regions.find((each) => each.id === el.dataset.mindRegion);
    if (region === undefined) continue;
    const rect = el.getBoundingClientRect();
    boxes.push({ region, left: rect.left - at.left, top: rect.top - at.top, width: rect.width, height: rect.height });
  }
  return {
    stacked: window.getComputedStyle(grid).display !== "grid",
    width: at.width,
    boxes,
    left: at.left,
    top: at.top,
  };
}

export function useRegionDrag(
  regions: readonly Region[],
  onDrop: (region: string, target: RegionTarget | null) => void,
) {
  const [drag, setDrag] = useState<LiveRegionDrag | null>(null);
  const press = useRef<Press | null>(null);
  const target = useRef<RegionTarget | null>(null);
  /** The pointer whose drag Esc ended while it was still down. */
  const escaped = useRef<number | null>(null);
  const latest = useRef({ regions, onDrop });
  useEffect(() => {
    latest.current = { regions, onDrop };
  }, [regions, onDrop]);

  const end = useCallback(() => {
    const current = press.current;
    current?.scroll?.stop();
    if (current?.timer) clearTimeout(current.timer);
    press.current = null;
    target.current = null;
    setDrag(null);
  }, []);

  const aim = useCallback((current: Press, x: number, y: number) => {
    const grid = readGrid(current.grid, latest.current.regions);
    const found =
      current.mode === "move"
        ? regionMoveAt(grid, current.region, x - grid.left, y - grid.top, current.grab)
        : regionSizeAt(grid, current.region, x - grid.left - current.over);
    target.current = found?.target ?? null;
    setDrag({
      region: current.region,
      mode: current.mode,
      pointerType: current.pointerType,
      x,
      y,
      target: found?.target ?? null,
      outline: found?.outline ?? null,
    });
  }, []);

  useEffect(() => {
    function onMove(event: PointerEvent) {
      const current = press.current;
      if (current === null || event.pointerId !== current.pointerId) return;
      if (current.pointerType === "mouse" && current.down && event.buttons === 0) {
        end();
        return;
      }
      current.down = event.buttons !== 0;
      if (!current.live) {
        const far = Math.hypot(event.clientX - current.x, event.clientY - current.y);
        if (current.pointerType === "touch" && current.mode === "move") {
          if (far > LONG_PRESS_SLOP_PX) end();
          return;
        }
        if (far < DRAG_SLOP_PX) return;
        current.live = true;
      }
      if (current.mode === "move") {
        current.scroll ??= edgeScroll(scrollingParent(current.grid), (x, y) => {
          if (press.current === current && current.live) aim(current, x, y);
        });
        current.scroll.at(event.clientX, event.clientY);
      }
      aim(current, event.clientX, event.clientY);
    }
    function onUp(event: PointerEvent) {
      if (escaped.current === event.pointerId) {
        escaped.current = null;
        swallowNextClick();
      }
      const current = press.current;
      if (current === null || event.pointerId !== current.pointerId) return;
      const to = target.current;
      end();
      if (!current.live) return;
      swallowNextClick();
      latest.current.onDrop(current.region, to);
    }
    function onCancel(event: PointerEvent) {
      if (escaped.current === event.pointerId) escaped.current = null;
      if (press.current !== null && event.pointerId === press.current.pointerId) end();
    }
    function onKey(event: KeyboardEvent) {
      if (event.key !== "Escape" || !press.current?.live) return;
      event.preventDefault();
      event.stopPropagation();
      escaped.current = press.current.pointerId;
      end();
    }
    function onTouchMove(event: TouchEvent) {
      if (press.current?.live && event.cancelable) event.preventDefault();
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
  }, [aim, end]);

  useEffect(
    () => () => {
      end();
      letClicksThrough();
    },
    [end],
  );

  /** Props for a region's header (`move`) and its corner (`size`). */
  const handleProps = useCallback(
    (region: string, mode: RegionDragMode) => ({
      onPointerDown(event: ReactPointerEvent<HTMLElement>) {
        if (event.button !== 0 && event.pointerType === "mouse") return;
        // A press on a button or the name field in the header is that control's.
        if ((event.target as Element).closest("button, input, [data-mind-nodrag]")) return;
        const box = event.currentTarget.closest<HTMLElement>("[data-mind-region]");
        const grid = box?.parentElement ?? null;
        if (press.current !== null || box === null || grid === null) return;
        escaped.current = null;
        letClicksThrough();
        const rect = box.getBoundingClientRect();
        const current: Press = {
          region,
          mode,
          pointerId: event.pointerId,
          pointerType: event.pointerType || "mouse",
          x: event.clientX,
          y: event.clientY,
          grab: event.clientX - rect.left,
          over: event.clientX - rect.right,
          grid,
          timer: null,
          live: false,
          down: event.buttons !== 0,
          scroll: null,
        };
        if (current.pointerType === "touch" && mode === "move") {
          current.timer = setTimeout(() => {
            current.timer = null;
            if (press.current !== current) return;
            current.live = true;
            aim(current, current.x, current.y);
          }, LONG_PRESS_MS);
        }
        press.current = current;
      },
    }),
    [aim],
  );

  return { drag, handleProps };
}
