// The Mind pane's one seam onto the engine.
//
// Lane E wrote the pane against a thin in-memory adapter here while lane D
// wrote the real engine (app/lib/v2/mind/{parse,store,arrange,links,undo}) in
// parallel. Now both are merged, every body below delegates to lane D: this
// file only keeps the narrow surface the pane was built on (`applyOp`,
// `parseMind`, `trayOf`, `linkOf` and the lookups) and maps it onto D's names.
// Nothing here parses, lays out, matches names or moves a card by itself.
//
// Pure: no storage, no clock, no DOM. Every function takes a board and gives a
// new one; nothing is mutated. Positions are a region and an order, never
// pixels (types.ts).

import { outline, reconcile, regionsInOrder as regionsSorted, placeRegions } from "@/app/lib/v2/mind/arrange";
import { linkOf as linkState, normalizeName, suggestFromData } from "@/app/lib/v2/mind/links";
import {
  LOOSE,
  MIND_CARD_CAP as ENGINE_CARD_CAP,
  REGION_COLS as ENGINE_REGION_COLS,
  readMind,
  refKey as engineRefKey,
  serializeMindSet,
  settle,
} from "@/app/lib/v2/mind/parse";
import {
  addIdea,
  addRegion,
  clearConcernLink,
  collapseRegion,
  linkConcern,
  moveCard,
  muteConcern,
  orderRegion,
  pileCard,
  removeRegion,
  renameRegion,
  unmuteConcern,
  pileFromTray,
  pileOf as enginePileOf,
  placeFromTray,
  placeRegion,
  removeCard,
  resizeRegion,
  setRegionPrivate,
  shiftRegion,
  topCards,
  unpileCard,
  type MindChange,
} from "@/app/lib/v2/mind/store";
import { repointCard } from "@/app/lib/v2/mind/repoint";
import type { Card, CardRef, MindScreenData, MindSet, Region, RegionCols } from "@/app/lib/v2/mind/types";

export { boardFor, firstBoard } from "@/app/lib/v2/mind/arrange";
export type { MindChange, MindEvent } from "@/app/lib/v2/mind/store";

// --------------------------------------------------------------- the ops

/** Every change the pane can make to a board. Drag, menu and keyboard all end here. */
export type MindOp =
  /** File a card into a region at a place in its reading order (also a reorder). */
  | { type: "move"; card: string; region: string; index: number }
  /** Take something from the tray and put it on the board, piled on `onto` when given. */
  | { type: "place"; ref: CardRef; region: string; index: number; onto?: string }
  | { type: "pile"; card: string; onto: string }
  | { type: "unpile"; card: string }
  /** A new region. Its id is the engine's, made from the name (`id` is a hint the engine does not need). */
  | { type: "regionAdd"; id: string; name: string }
  | { type: "regionShift"; region: string; by: -1 | 1 }
  /** Drop a region on a cell of the wide grid; what is there gives way downwards. */
  | { type: "regionPlace"; region: string; col: number; row: number }
  /** Drop a region at a place in the reading order, from 0. */
  | { type: "regionOrder"; region: string; index: number }
  | { type: "regionResize"; region: string; cols: RegionCols }
  | { type: "regionCollapse"; region: string; collapsed: boolean }
  | { type: "regionPrivate"; region: string; private: boolean }
  /** A concern is muted (never offered again); any other card is taken off the board. */
  | { type: "mute"; card: string }
  /** Link a concern to a group, or clear it with null (a cleared link is never re-matched). */
  | { type: "link"; path: string; group: string | null }
  | { type: "trayAdd"; ref: CardRef }
  /** Point a card whose note moved at where the note is now. */
  | { type: "repoint"; card: string; path: string }
  /** Offer a muted concern again: it comes back through the tray. */
  | { type: "unmute"; path: string }
  /** Take a card off the board (a concern goes back to the tray; a missing one is gone). */
  | { type: "remove"; card: string }
  | { type: "regionRename"; region: string; name: string }
  /** Take a region away; its cards go to the end of "loose", in order. */
  | { type: "regionRemove"; region: string };

/** A link cleared by the person: kept, so the name match is never offered again (links.ts). */
export const CLEARED_LINK = "";

export const REGION_COLS: readonly RegionCols[] = ENGINE_REGION_COLS;

/** The most cards one board holds. */
export const MIND_CARD_CAP = ENGINE_CARD_CAP;

export const LOOSE_REGION = LOOSE;

// ------------------------------------------------------------ references

/** One string per thing a card can point at, so the same thing is never on the board twice. */
export const refKey = engineRefKey;

/** An idea that lives only on this board (typed here, never written to the vault). */
export function isOwnIdea(ref: CardRef): boolean {
  return ref.kind === "idea" && ref.path === null;
}

// ------------------------------------------------------- reading order

/** Regions in reading order: row, then column. */
export function regionsInOrder(set: MindSet): Region[] {
  return regionsSorted(set.regions);
}

/** The cards at the top of a region (pile members ride on their root), in order. */
export function cardsIn(set: MindSet, region: string): Card[] {
  return topCards(set, region);
}

/** The cards piled on a root card, in order. */
export const pileOf = enginePileOf;

/** Every top card on the board in reading order, region by region (pile members ride on their root). */
export function readingOrder(set: MindSet): Card[] {
  return outline(set).flatMap((section) => section.entries.map((entry) => entry.card));
}

// ---------------------------------------------------------------- apply

const NO_CHANGE = (set: MindSet): MindChange => ({ set, event: null });

/** The thing in the tray, put there first when the pane offers one the stored tray does not hold yet. */
function inTray(set: MindSet, ref: CardRef): MindSet {
  const key = engineRefKey(ref);
  if (set.tray.some((item) => engineRefKey(item) === key)) return set;
  if (set.cards.some((card) => engineRefKey(card.ref) === key)) return set;
  return { ...set, tray: [...set.tray, ref] };
}

/**
 * The board after one op, with the engine's event (what the tutorial
 * completes on) and the reason when it was refused. A refused op, or one
 * that changes nothing, gives the SAME board back.
 */
export function applyOpChange(set: MindSet, op: MindOp): MindChange {
  switch (op.type) {
    case "move":
      return moveCard(set, op.card, op.region, op.index);
    case "place": {
      const key = engineRefKey(op.ref);
      if (set.cards.some((card) => engineRefKey(card.ref) === key)) return NO_CHANGE(set);
      const ready = inTray(set, op.ref);
      const change =
        op.onto === undefined ? placeFromTray(ready, key, op.region, op.index) : pileFromTray(ready, key, op.onto);
      return change.event === null ? { ...change, set } : change;
    }
    case "pile":
      return pileCard(set, op.card, op.onto);
    case "unpile":
      return unpileCard(set, op.card);
    case "regionAdd":
      return addRegion(set, op.name.trim() || "New region");
    case "regionShift":
      return shiftRegion(set, op.region, op.by);
    case "regionPlace":
      return placeRegion(set, op.region, op.col, op.row);
    case "regionOrder":
      return orderRegion(set, op.region, op.index);
    case "regionResize":
      return resizeRegion(set, op.region, op.cols);
    case "regionCollapse":
      return collapseRegion(set, op.region, op.collapsed);
    case "regionPrivate":
      return setRegionPrivate(set, op.region, op.private);
    case "mute": {
      const card = set.cards.find((c) => c.id === op.card);
      if (card === undefined) return NO_CHANGE(set);
      return card.ref.kind === "concern" ? muteConcern(set, card.ref.path) : removeCard(set, card.id);
    }
    case "link":
      return op.group === null ? clearConcernLink(set, op.path) : linkConcern(set, op.path, op.group);
    case "repoint":
      return repointCard(set, op.card, op.path);
    case "unmute":
      return unmuteConcern(set, op.path);
    case "remove":
      return removeCard(set, op.card);
    case "regionRename":
      return renameRegion(set, op.region, op.name);
    case "regionRemove":
      return removeRegion(set, op.region);
    case "trayAdd": {
      const ref = op.ref;
      if (ref.kind === "idea" && ref.path === null) return addIdea(set, ref.id, ref.text);
      const next = inTray(set, ref);
      return next === set ? NO_CHANGE(set) : { set: next, event: null };
    }
  }
}

/** The board after one op. An op that names nothing on the board gives the board back unchanged. */
export function applyOp(set: MindSet, op: MindOp): MindSet {
  return applyOpChange(set, op).set;
}

// ------------------------------------------------------------ the grid

/** Where a region is drawn on the 12 column grid: grid lines, 1 based. */
export interface RegionPlace {
  col: number;
  row: number;
  cols: RegionCols;
}

/**
 * Where each region is drawn on the wide grid: the engine's 12 column places
 * (arrange.ts `placeRegions`; settled regions never share a cell),
 * with the saved rows numbered 1, 2, 3... so a gap in the saved rows never
 * draws as empty grid rows. Nothing stored changes; this is only the drawing.
 */
export function regionPlaces(set: MindSet): Map<string, RegionPlace> {
  // Settled first (parse.ts `settle`, idempotent), so a board that did not come
  // through the engine is still drawn on the grid with no two regions in a cell.
  const places = placeRegions(settle(set).regions, 12);
  const rows = [...new Set(places.map((place) => place.row))].sort((a, b) => a - b);
  const line = new Map(rows.map((row, at) => [row, at + 1]));
  const out = new Map<string, RegionPlace>();
  for (const place of places) {
    out.set(place.id, { col: place.col, row: line.get(place.row) ?? 1, cols: place.cols as RegionCols });
  }
  return out;
}

// ----------------------------------------------------------------- links

/** How names are matched (links.ts `normalizeName`). */
export const normalName = normalizeName;

/**
 * The name matches for a board the engine has not reconciled, kept per board:
 * every unlinked concern asks for them, and several hundred notes would each
 * match every name again.
 */
const suggested = new WeakMap<MindSet, { data: MindScreenData; set: MindSet }>();
function suggestedFor(set: MindSet, data: MindScreenData): MindSet {
  const kept = suggested.get(set);
  if (kept?.data === data) return kept.set;
  const next = suggestFromData(set, data);
  suggested.set(set, { data, set: next });
  return next;
}

/**
 * The group a concern is linked to and how: "confirmed" when the person made
 * or confirmed the link, "name" when the engine only suggests it from a
 * matching name, null when it has none (or the person cleared it). A board the
 * engine has not reconciled yet gets its suggestions worked out here.
 */
export function linkOf(
  set: MindSet,
  data: MindScreenData,
  path: string,
): { group: string; by: "confirmed" | "name" } | null {
  let link = linkState(set, path);
  if (link.state === "none") link = linkState(suggestedFor(set, data), path);
  if (link.state === "confirmed") return { group: link.group, by: "confirmed" };
  if (link.state === "suggested") return { group: link.group, by: "name" };
  return null;
}

// ------------------------------------------------------------------ tray

/**
 * What waits in the tray as drawn: the board's own tray brought up to date by
 * the engine (arrange.ts `reconcile`): concerns, groups and vault ideas the
 * board has never had are added at the end, nothing muted comes back, and
 * nothing on the board moves. Nothing is saved here; placing one saves it.
 */
export function trayOf(set: MindSet, data: MindScreenData): CardRef[] {
  return reconcile(set, data).tray;
}

// -------------------------------------------------------- parse and save

export type ParsedMind =
  | { kind: "ok"; set: MindSet }
  /** A board saved by another build (a `version` other than this one's): kept, unread and untouched. */
  | { kind: "unknown" }
  /**
   * Text that is no board at all: cut short by a write that never finished,
   * or not JSON. No build can read it, so it does not lock the board; the
   * caller keeps a copy of it before saving over it.
   */
  | { kind: "corrupt" }
  /** Nothing saved. */
  | { kind: "empty" };

/** A saved board, read by the engine (parse.ts `readMind`). */
export function parseMind(text: string | null): ParsedMind {
  if (text === null || text === "") return { kind: "empty" };
  const read = readMind(text);
  if (read.kind === "board") return { kind: "ok", set: read.set };
  if (read.kind === "foreign") return { kind: "unknown" };
  return { kind: "corrupt" };
}

export function serializeMind(set: MindSet): string {
  return serializeMindSet(set);
}
