// What the person does to the board, and where the board is kept.
//
// EVERY OP IS PURE. It takes a board and returns a `MindChange`: the next board
// and the event that says what happened ("moved Short film to making, 2 of 4"
// is built from it by the pane, which knows the titles). An op that changes
// nothing, or is refused, returns the SAME board and a null event, with the
// reason when it was refused. The tutorial completes a step on the event, so it
// is the same whether the move came from a drag, the menu or the keyboard.
//
// A CARD THE PERSON TOUCHES BECOMES THEIRS. Every op that puts a card somewhere
// marks it `placedBy: "user"`, and nothing in arrange.ts ever moves such a card.
//
// Ids are never invented here: a card's id is its thing's key (parse.ts
// cardIdFor), a region's id comes from its name (`regionIdFor`), and an idea's
// id is handed in by the caller. No clock, no randomness.
//
// STORAGE is injected (`MindStorage`, the two methods of localStorage), so the
// refusal to write over a board of another version is tested, not hoped for.

import { clearLink, confirmLink, linkTo } from "./links";
import {
  GRID_COLUMNS,
  LOOSE,
  MAX_ID,
  MAX_ROW,
  MAX_TEXT,
  MIND_CARD_CAP,
  cardIdFor,
  compareRegions,
  readMind,
  refKey,
  serializeMindSet,
  settle,
  settleRegions,
  snapCols,
  type MindRead,
} from "./parse";
import type { Card, CardRef, IdeaRef, MindSet, Region, RegionCols } from "./types";

export const MIND_KEY = "mb-v2-mind";

/**
 * The sample's board lives under its own key, never the person's: practice on
 * the sample (and Reset sample) can then never touch a real board, and a real
 * board never starts from the sample's invented cards.
 */
export const MIND_SAMPLE_KEY = "mb-v2-mind-sample";

/** Where the tutorial's small practice board is kept while it is open (tutorial/practice-mind.ts). */
export const MIND_PRACTICE_KEY = "mb-v2-mind-practice";

/** Where a board is kept: the practice board's key, the sample's own, or the person's (one per account when the source names it). */
export function mindKeyFor(data: { sample?: boolean; practice?: boolean; account?: string }): string {
  if (data.practice === true) return MIND_PRACTICE_KEY;
  if (data.sample === true) return MIND_SAMPLE_KEY;
  return data.account === undefined ? MIND_KEY : `${MIND_KEY}:${data.account}`;
}
export const ROOM_KEY = "mb-v2-room";

// ------------------------------------------------------------------ events

export type MindEventKind =
  | "move"
  | "file"
  | "place"
  | "pile"
  | "unpile"
  | "remove"
  | "mute"
  | "unmute"
  | "idea"
  | "link"
  | "repoint"
  | "region-add"
  | "region-move"
  | "region-resize"
  | "region-collapse"
  | "region-rename"
  | "region-private"
  | "region-remove";

export interface MindEvent {
  kind: MindEventKind;
  /** The card it was about, when it was about one. */
  card?: string;
  /** The region it ended in, or the region it was about. */
  region?: string;
  /** The card a pile was made on (the pile's bottom card). */
  onto?: string;
  /** Where the card ended, from 1, among its region's piles and loose cards. */
  position?: { at: number; of: number };
}

export type MindRefusal = "unknown-card" | "unknown-region" | "cap" | "same" | "loose" | "empty";

export interface MindChange {
  set: MindSet;
  event: MindEvent | null;
  refused?: MindRefusal;
}

function unchanged(set: MindSet, refused?: MindRefusal): MindChange {
  return refused === undefined ? { set, event: null } : { set, event: null, refused };
}

/** Whether two boards would be stored the same: the test for "nothing changed". */
export function sameBoard(a: MindSet, b: MindSet): boolean {
  return a === b || serializeMindSet(a) === serializeMindSet(b);
}

function changed(before: MindSet, next: MindSet, event: MindEvent | ((set: MindSet) => MindEvent)): MindChange {
  const set = settle(next);
  if (sameBoard(set, before)) return unchanged(before, "same");
  return { set, event: typeof event === "function" ? event(set) : event };
}

// ------------------------------------------------------------------ lookups

export function cardById(set: MindSet, id: string): Card | undefined {
  return set.cards.find((card) => card.id === id);
}

export function regionById(set: MindSet, id: string): Region | undefined {
  return set.regions.find((region) => region.id === id);
}

/** The cards of a region that are not in a pile or are a pile's bottom, in order. */
export function topCards(set: MindSet, region: string): Card[] {
  return set.cards
    .filter((card) => card.region === region && card.pile === undefined)
    .sort((a, b) => a.index - b.index);
}

/** The cards piled on a card, in order, not counting the card itself. */
export function pileOf(set: MindSet, root: string): Card[] {
  return set.cards.filter((card) => card.pile === root).sort((a, b) => a.index - b.index);
}

/** Where a card sits, from 1, among its region's top cards. A piled card reports its pile's. */
export function positionOf(set: MindSet, id: string): { at: number; of: number } | null {
  const card = cardById(set, id);
  if (card === undefined) return null;
  const top = card.pile ?? card.id;
  const list = topCards(set, card.region);
  const at = list.findIndex((other) => other.id === top);
  return at < 0 ? null : { at: at + 1, of: list.length };
}

function eventFor(set: MindSet, kind: MindEventKind, card: string, extra: Partial<MindEvent> = {}): MindEvent {
  const placed = cardById(set, card);
  const event: MindEvent = { kind, card, ...extra };
  if (placed !== undefined) {
    event.region = placed.region;
    const position = positionOf(set, card);
    if (position !== null) event.position = position;
  }
  return event;
}

// --------------------------------------------------------------- card ops

/**
 * Put a card at a place among a region's top cards (0 is first; past the end
 * is last). A piled card leaves its pile; a pile's bottom card takes its pile
 * with it.
 */
export function moveCard(set: MindSet, id: string, region: string, index: number): MindChange {
  const card = cardById(set, id);
  if (card === undefined) return unchanged(set, "unknown-card");
  if (regionById(set, region) === undefined) return unchanged(set, "unknown-region");
  const others = topCards(set, region).filter((other) => other.id !== id);
  const at = Math.max(0, Math.min(others.length, Math.floor(index)));
  const next = settle({
    ...set,
    cards: set.cards.map((other) => {
      if (other.id === id) {
        const moved: Card = { ...other, region, index: at - 0.5, placedBy: "user" };
        delete moved.pile;
        return moved;
      }
      if (other.pile === id) return { ...other, region };
      if (other.region === region && other.pile === undefined) {
        const place = others.findIndex((top) => top.id === other.id);
        return place === other.index ? other : { ...other, index: place };
      }
      return other;
    }),
  });
  if (sameBoard(next, set)) return unchanged(set, "same");
  return { set: next, event: eventFor(next, "move", id) };
}

/** File a card at the end of a region. */
export function fileCard(set: MindSet, id: string, region: string): MindChange {
  const change = moveCard(set, id, region, Number.MAX_SAFE_INTEGER);
  return change.event === null ? change : { ...change, event: { ...change.event, kind: "file" } };
}

/** Take a thing out of the tray and put it on the board. */
export function placeFromTray(set: MindSet, key: string, region: string, index: number): MindChange {
  const ref = set.tray.find((item) => refKey(item) === key);
  if (ref === undefined) return unchanged(set, "unknown-card");
  if (regionById(set, region) === undefined) return unchanged(set, "unknown-region");
  if (set.cards.length >= MIND_CARD_CAP) return unchanged(set, "cap");
  const id = cardIdFor(ref);
  const card: Card = { id, ref, region, index: Number.MAX_SAFE_INTEGER, size: 1, placedBy: "user" };
  const added: MindSet = settle({
    ...set,
    cards: [...set.cards, card],
    tray: set.tray.filter((item) => refKey(item) !== key),
  });
  const moved = moveCard(added, id, region, index).set;
  return { set: moved, event: eventFor(moved, "place", id) };
}

/**
 * Pile a card on another. Whatever pile the target is in, the card joins it
 * at the top; a card that was a pile's bottom brings its own pile along.
 */
export function pileCard(set: MindSet, id: string, onto: string): MindChange {
  const card = cardById(set, id);
  const target = cardById(set, onto);
  if (card === undefined || target === undefined) return unchanged(set, "unknown-card");
  const root = target.pile ?? target.id;
  if (root === id || card.pile === root) return unchanged(set, "same");
  const rootCard = cardById(set, root) as Card;
  // Past every card already on the pile: the card, then what was piled on it.
  const top = 1e9;
  const next = settle({
    ...set,
    cards: set.cards.map((other) => {
      if (other.id === id || other.pile === id) {
        return {
          ...other,
          region: rootCard.region,
          pile: root,
          index: other.id === id ? top : top + 1 + other.index,
          placedBy: other.id === id ? "user" : other.placedBy,
        };
      }
      return other;
    }),
  });
  return { set: next, event: eventFor(next, "pile", id, { onto: root }) };
}

/** Pile a thing straight from the tray onto a card. */
export function pileFromTray(set: MindSet, key: string, onto: string): MindChange {
  const target = cardById(set, onto);
  if (target === undefined) return unchanged(set, "unknown-card");
  const placed = placeFromTray(set, key, target.region, Number.MAX_SAFE_INTEGER);
  if (placed.event === null) return placed;
  const ref = set.tray.find((item) => refKey(item) === key) as CardRef;
  const piled = pileCard(placed.set, cardIdFor(ref), onto);
  return piled.event === null ? placed : piled;
}

/** Take a card out of its pile, just after the pile. */
export function unpileCard(set: MindSet, id: string): MindChange {
  const card = cardById(set, id);
  if (card === undefined) return unchanged(set, "unknown-card");
  if (card.pile === undefined) return unchanged(set, "same");
  const root = cardById(set, card.pile) as Card;
  const next = settle({
    ...set,
    cards: set.cards.map((other) => {
      if (other.id !== id) return other;
      const out: Card = { ...other, index: root.index + 0.5, placedBy: "user" };
      delete out.pile;
      return out;
    }),
  });
  return { set: next, event: eventFor(next, "unpile", id) };
}

/**
 * Take a card off the board. What was piled on it stays where the pile was.
 * The thing it pointed at is not touched; a concern or a vault idea comes back
 * in the tray on the next reconcile unless it is muted, and an idea only the
 * board holds goes straight back to the tray.
 */
export function removeCard(set: MindSet, id: string): MindChange {
  const card = cardById(set, id);
  if (card === undefined) return unchanged(set, "unknown-card");
  const members = pileOf(set, id);
  // An idea not yet written to the vault exists only on this card: it goes
  // back to the tray (newest last), so removing it never loses the words.
  const keep = card.ref.kind === "idea" && card.ref.path === null;
  const next = settle({
    ...set,
    tray: keep ? [...set.tray, card.ref] : set.tray,
    cards: set.cards
      .filter((other) => other.id !== id)
      .map((other) => {
        if (other.pile !== id) return other;
        const out: Card = { ...other };
        if (other.id === members[0].id) {
          // The first card on the pile becomes its bottom, in the pile's place.
          delete out.pile;
          out.index = card.index;
        } else {
          out.pile = members[0].id;
        }
        return out;
      }),
  });
  return { set: next, event: { kind: "remove", card: id, region: card.region } };
}

function concernKey(path: string): string {
  return refKey({ kind: "concern", path });
}

/** Never offer a concern again: off the board, out of the tray, on the muted list. */
export function muteConcern(set: MindSet, path: string): MindChange {
  if (path.length === 0) return unchanged(set, "empty");
  const key = concernKey(path);
  const card = set.cards.find((other) => refKey(other.ref) === key);
  const base = card === undefined ? set : removeCard(set, card.id).set;
  const tray = base.tray.filter((ref) => refKey(ref) !== key);
  const muted = base.muted.includes(path) ? base.muted : [...base.muted, path];
  if (base === set && tray.length === set.tray.length && muted === set.muted) return unchanged(set, "same");
  const next = settle({ ...base, tray, muted });
  return { set: next, event: { kind: "mute", card: card?.id ?? key, region: card?.region } };
}

/** Offer a muted concern again (it comes back through the tray). */
export function unmuteConcern(set: MindSet, path: string): MindChange {
  if (!set.muted.includes(path)) return unchanged(set, "same");
  const next = { ...set, muted: set.muted.filter((other) => other !== path) };
  return { set: next, event: { kind: "unmute", card: concernKey(path) } };
}

/** An idea typed on the board. It waits in the tray, the newest last. */
export function addIdea(set: MindSet, id: string, words: string): MindChange {
  // Held to what the board keeps, so a reload never drops the only copy of the words.
  const text = words.trim().slice(0, MAX_TEXT);
  if (id.length === 0 || id.length > MAX_ID || text === "") return unchanged(set, "empty");
  const ref: IdeaRef = { kind: "idea", id, text, path: null };
  const key = refKey(ref);
  if (set.tray.some((item) => refKey(item) === key) || set.cards.some((card) => refKey(card.ref) === key)) {
    return unchanged(set, "same");
  }
  const next = { ...set, tray: [...set.tray, ref] };
  return { set: next, event: { kind: "idea", card: key } };
}

/** Make a card one or two cells wide. */
export function resizeCard(set: MindSet, id: string, size: 1 | 2): MindChange {
  const card = cardById(set, id);
  if (card === undefined) return unchanged(set, "unknown-card");
  if (card.size === size) return unchanged(set, "same");
  const next = {
    ...set,
    cards: set.cards.map((other) => (other.id === id ? { ...other, size, placedBy: "user" as const } : other)),
  };
  return changed(set, next, (settled) => eventFor(settled, "move", id));
}

// ---------------------------------------------------------------- link ops

function linkChange(before: MindSet, next: MindSet, path: string): MindChange {
  if (next === before) return unchanged(before, "same");
  return { set: next, event: { kind: "link", card: refKey({ kind: "concern", path }) } };
}

/** Link a concern to a group, confirmed ("Link to group..."). Undoable like any op. */
export function linkConcern(set: MindSet, path: string, group: string): MindChange {
  return linkChange(set, linkTo(set, path, group), path);
}

/** Confirm a "linked by name" suggestion. */
export function confirmConcernLink(set: MindSet, path: string): MindChange {
  return linkChange(set, confirmLink(set, path), path);
}

/** Clear a concern's link, and suggest nothing for it again. */
export function clearConcernLink(set: MindSet, path: string): MindChange {
  return linkChange(set, clearLink(set, path), path);
}

// -------------------------------------------------------------- region ops

/** A region id from its name, unique on the board, the same every time. */
export function regionIdFor(set: MindSet, name: string): string {
  const base =
    name
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40) || "region";
  const taken = new Set(set.regions.map((region) => region.id));
  if (!taken.has(base)) return base;
  for (let n = 2; ; n += 1) if (!taken.has(`${base}-${n}`)) return `${base}-${n}`;
}

/**
 * A new region, named by the person, in the first free spot of its width in
 * reading order (above "loose" when there is room).
 */
export function addRegion(set: MindSet, name: string, cols: RegionCols = 6): MindChange {
  const title = name.trim().slice(0, 80);
  if (title === "") return unchanged(set, "empty");
  const id = regionIdFor(set, title);
  const width = snapCols(cols);
  const fits = (col: number, row: number) =>
    set.regions.every(
      (other) => other.row !== row || col + width <= other.col || other.col + other.cols <= col,
    );
  const looseRow = set.regions.find((region) => region.id === LOOSE)?.row ?? MAX_ROW;
  let spot: { col: number; row: number } | null = null;
  for (let row = 1; row < looseRow && spot === null; row += 1) {
    for (let col = 1; col + width - 1 <= GRID_COLUMNS; col += 1) {
      if (fits(col, row)) {
        spot = { col, row };
        break;
      }
    }
  }
  // No room above loose: it goes where loose was, and loose gives way below.
  const region: Region = {
    id,
    name: title,
    private: false,
    col: spot?.col ?? 1,
    row: spot?.row ?? looseRow,
    cols: width,
    collapsed: false,
  };
  const regions = settleRegions([...set.regions, region], [id]);
  return changed(set, { ...set, regions }, { kind: "region-add", region: id });
}

function updateRegion(
  set: MindSet,
  id: string,
  kind: MindEventKind,
  update: (region: Region) => Region,
): MindChange {
  const region = regionById(set, id);
  if (region === undefined) return unchanged(set, "unknown-region");
  const next = update(region);
  if (
    next.name === region.name &&
    next.col === region.col &&
    next.row === region.row &&
    next.cols === region.cols &&
    next.collapsed === region.collapsed &&
    next.private === region.private
  ) {
    return unchanged(set, "same");
  }
  const regions = settleRegions(
    set.regions.map((other) => (other.id === id ? next : other)),
    [id],
  );
  return changed(set, { ...set, regions }, { kind, region: id });
}

/** Put a region at a cell of the grid. Whatever it lands on gives way downwards. */
export function moveRegion(set: MindSet, id: string, col: number, row: number): MindChange {
  return updateRegion(set, id, "region-move", (region) => ({
    ...region,
    col: Math.max(1, Math.min(GRID_COLUMNS - region.cols + 1, Math.round(col))),
    row: Math.max(1, Math.min(MAX_ROW, Math.round(row))),
  }));
}

/** Change a region's width, snapped to the grid's widths and kept on the grid. */
export function resizeRegion(set: MindSet, id: string, cols: number): MindChange {
  return updateRegion(set, id, "region-resize", (region) => {
    const width = snapCols(Math.max(1, Math.min(GRID_COLUMNS, Math.round(cols))));
    return { ...region, cols: width, col: Math.min(region.col, GRID_COLUMNS - width + 1) };
  });
}

function regionsOverlap(a: Region, b: Region): boolean {
  return a.row === b.row && a.col < b.col + b.cols && b.col < a.col + a.cols;
}

/** Whether regions share no cell and read in exactly the order of `ids`. */
function readsAs(regions: readonly Region[], ids: readonly string[]): boolean {
  for (let i = 0; i < regions.length; i += 1) {
    for (let j = i + 1; j < regions.length; j += 1) if (regionsOverlap(regions[i], regions[j])) return false;
  }
  const order = [...regions].sort(compareRegions).map((region) => region.id);
  return order.length === ids.length && order.every((other, at) => other === ids[at]);
}

/**
 * Lay regions out in a given reading order, moving as few as it can: the ones
 * before `from` stay, and each after it keeps its own place when that still
 * comes after the one before it. Otherwise it goes on the same row just past
 * the one before it, if its width fits there, or else on the next row at its
 * own column. Widths never change.
 */
function flowFrom(ordered: readonly Region[], from: number, cell: { row: number; col: number }): Region[] {
  const placed: Region[] = ordered.slice(0, from);
  const free = (candidate: Region) => placed.every((other) => !regionsOverlap(candidate, other));
  for (const region of ordered.slice(from)) {
    const prev = placed[placed.length - 1];
    if (placed.length === from) {
      // The region moving up tries the cell the other one held first.
      const there = { ...region, row: cell.row, col: Math.min(cell.col, GRID_COLUMNS - region.cols + 1) };
      if ((prev === undefined || compareRegions(prev, there) < 0) && free(there)) {
        placed.push(there);
        continue;
      }
    }
    if (prev === undefined || (compareRegions(prev, region) < 0 && free(region))) {
      placed.push(region);
      continue;
    }
    const start = prev.col + prev.cols;
    const col = Math.max(start, region.col);
    const sameRow = { ...region, row: prev.row, col };
    if (col + region.cols - 1 <= GRID_COLUMNS && free(sameRow)) {
      placed.push(sameRow);
      continue;
    }
    const startRow = { ...region, row: prev.row, col: start };
    if (start + region.cols - 1 <= GRID_COLUMNS && free(startRow)) {
      placed.push(startRow);
      continue;
    }
    // Every region placed so far reads before `prev`, so the next row is empty.
    placed.push({ ...region, row: prev.row + 1 });
  }
  return placed;
}

/**
 * Close the rows a move left empty, so pressing Move up/down again and again
 * never makes the board taller and taller. Rows that were empty before stay.
 */
function closeEmptiedRows(before: readonly Region[], after: Region[]): Region[] {
  const had = new Set(before.map((region) => region.row));
  const has = new Set(after.map((region) => region.row));
  const emptied = [...had].filter((row) => !has.has(row));
  if (emptied.length === 0) return after;
  return after.map((region) => {
    const lift = emptied.filter((row) => row < region.row).length;
    return lift === 0 ? region : { ...region, row: region.row - lift };
  });
}

/**
 * Move a region one place up or down the reading order (the phone's "Move
 * up/down"). Afterwards the two have traded places in reading order and every
 * other region reads where it did. Widths stay their own: two regions on one
 * row trade sides within the span they held, two of a shape trade cells, and
 * otherwise the regions from the pair on are laid out again in the new order,
 * each kept where it was when it can be.
 */
export function shiftRegion(set: MindSet, id: string, by: -1 | 1): MindChange {
  const order = [...set.regions].sort(compareRegions);
  const at = order.findIndex((region) => region.id === id);
  if (at < 0) return unchanged(set, "unknown-region");
  const neighbour = order[at + by];
  if (neighbour === undefined) return unchanged(set, "same");
  const first = Math.min(at, at + by);
  const upper = order[first];
  const lower = order[first + 1];
  const target = order.map((region) => region.id);
  target[first] = lower.id;
  target[first + 1] = upper.id;

  const withPlaces = (places: Map<string, Region>) =>
    set.regions.map((region) => places.get(region.id) ?? region);
  const candidates: Array<() => Region[]> = [
    // One row: the later one moves to the left edge of the pair, the earlier
    // one ends where the pair ended. Nothing else is in that span.
    () => {
      if (upper.row !== lower.row) return [];
      const left = upper.col;
      const right = lower.col + lower.cols;
      return withPlaces(
        new Map([
          [lower.id, { ...lower, col: left }],
          [upper.id, { ...upper, col: right - upper.cols }],
        ]),
      );
    },
    // Two of a shape trade cells.
    () =>
      withPlaces(
        new Map([
          [upper.id, { ...upper, row: lower.row, col: Math.min(lower.col, GRID_COLUMNS - upper.cols + 1) }],
          [lower.id, { ...lower, row: upper.row, col: Math.min(upper.col, GRID_COLUMNS - lower.cols + 1) }],
        ]),
      ),
    () => {
      const ordered = target.map((other) => order.find((region) => region.id === other) as Region);
      const places = new Map(flowFrom(ordered, first, upper).map((region) => [region.id, region]));
      return withPlaces(places);
    },
  ];
  for (const candidate of candidates) {
    const regions = closeEmptiedRows(set.regions, candidate());
    if (regions.length === 0 || !readsAs(regions, target)) continue;
    return changed(set, { ...set, regions }, { kind: "region-move", region: id });
  }
  // Not reached on a settled board; never a move that reads wrong.
  return unchanged(set, "same");
}

/**
 * Put a region at a cell by hand (a drag on the grid). What it lands on gives
 * way downwards, as in `moveRegion`, and a row it leaves empty is closed, so
 * dragging back and forth never makes the board taller.
 */
export function placeRegion(set: MindSet, id: string, col: number, row: number): MindChange {
  const moved = moveRegion(set, id, col, row);
  if (moved.event === null) return moved;
  const regions = closeEmptiedRows(set.regions, moved.set.regions);
  return changed(set, { ...set, regions }, moved.event);
}

/**
 * Put a region at a place in the reading order, from 0 (a drag where regions
 * are stacked): the steps "Move up" and "Move down" would take, as one change.
 */
export function orderRegion(set: MindSet, id: string, index: number): MindChange {
  const at = [...set.regions].sort(compareRegions).findIndex((region) => region.id === id);
  if (at < 0) return unchanged(set, "unknown-region");
  const to = Math.max(0, Math.min(set.regions.length - 1, Math.round(index)));
  let next = set;
  for (let n = 0; n < Math.abs(to - at); n += 1) next = shiftRegion(next, id, to > at ? 1 : -1).set;
  return changed(set, next, { kind: "region-move", region: id });
}

export function collapseRegion(set: MindSet, id: string, collapsed: boolean): MindChange {
  return updateRegion(set, id, "region-collapse", (region) => ({ ...region, collapsed }));
}

export function renameRegion(set: MindSet, id: string, name: string): MindChange {
  const title = name.trim().slice(0, 80);
  if (title === "") return unchanged(set, "empty");
  return updateRegion(set, id, "region-rename", (region) => ({ ...region, name: title }));
}

/** "Private in room view". Making a region private also closes it. */
export function setRegionPrivate(set: MindSet, id: string, value: boolean): MindChange {
  return updateRegion(set, id, "region-private", (region) => ({
    ...region,
    private: value,
    collapsed: value ? true : region.collapsed,
  }));
}

/** Take a region away. Its cards are filed at the end of "loose", in their order. */
export function removeRegion(set: MindSet, id: string): MindChange {
  if (id === LOOSE) return unchanged(set, "loose");
  if (regionById(set, id) === undefined) return unchanged(set, "unknown-region");
  const tail = topCards(set, LOOSE).length;
  const cards = set.cards.map((card) =>
    card.region === id
      ? { ...card, region: LOOSE, index: card.pile === undefined ? tail + card.index : card.index }
      : card,
  );
  const next = { ...set, regions: set.regions.filter((region) => region.id !== id), cards };
  return changed(set, next, { kind: "region-remove", region: id });
}

// ----------------------------------------------------------------- storage

/** The two methods of localStorage the Mind uses, so tests can hand in their own. */
export interface MindStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** What the browser has. A storage that throws reads as nothing stored. */
export function loadMind(storage: MindStorage, key: string = MIND_KEY): MindRead {
  try {
    return readMind(storage.getItem(key));
  } catch {
    return { kind: "none" };
  }
}

export type MindSave = "saved" | "kept-foreign" | "failed";

/**
 * Save the board, unless storage holds a board of another version: that one
 * is the person's latest from a newer build, and is left exactly as it is
 * unless `replaceForeign` says they chose to start over.
 */
export function saveMind(
  storage: MindStorage,
  set: MindSet,
  options: { replaceForeign?: boolean; key?: string } = {},
): MindSave {
  const key = options.key ?? MIND_KEY;
  try {
    if (options.replaceForeign !== true && readMind(storage.getItem(key)).kind === "foreign") {
      return "kept-foreign";
    }
    storage.setItem(key, serializeMindSet(set));
    return "saved";
  } catch {
    return "failed";
  }
}

/** Room view, per device. Only the literal "1" turns it on. */
export function loadRoom(storage: MindStorage): boolean {
  try {
    return storage.getItem(ROOM_KEY) === "1";
  } catch {
    return false;
  }
}

export function saveRoom(storage: MindStorage, on: boolean): boolean {
  try {
    storage.setItem(ROOM_KEY, on ? "1" : "0");
    return true;
  } catch {
    return false;
  }
}
