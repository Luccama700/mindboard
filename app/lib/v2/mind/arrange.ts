// What the system may do to the board by itself, and the orders it is read in.
//
// THE SYSTEM ONLY EVER TOUCHES WHAT IT PLACED. It lays out the first board
// (every card `auto`), puts new things in the tray, and reflows `auto` cards
// inside a region. It never moves a card the person placed, never removes one,
// and never brings back a muted concern. `reconcile` runs on every load and is
// idempotent: a second run changes nothing.
//
// READING ORDER is the one order everything else is built from: regions by
// row, then column, then id; inside a region, its top cards by index, each
// followed by its pile. It does not depend on how wide the container is, so a
// board read on the phone, by a screen reader or on the 12 column grid is the
// same list in the same order (`placeRegions` only changes where regions sit).
//
// Pure: handed the desk's data, never reads anything itself.
//
// Named arrange.ts, not layout.ts as the plan had it: Next treats a file called
// `layout` anywhere under app/ as a route layout and the build breaks on it
// (__tests__/v2-reserved-filenames.test.ts).

import { groupOf, linkedGroups, suggestLinks } from "./links";
import {
  GRID_COLUMNS,
  LOOSE,
  MAX_PATH,
  MAX_TEXT,
  MIND_CARD_CAP,
  MIND_VERSION,
  cardIdFor,
  compareRegions,
  refKey,
  settle,
} from "./parse";
import type {
  Card,
  CardRef,
  MindConcern,
  MindScreenData,
  MindSet,
  Region,
  VaultRole,
} from "./types";

// ------------------------------------------------------------ reading order

export function regionsInOrder(regions: readonly Region[]): Region[] {
  return [...regions].sort(compareRegions);
}

export interface OutlineEntry {
  card: Card;
  /** The cards piled on it, in order. */
  pile: Card[];
}

export interface OutlineSection {
  region: Region;
  entries: OutlineEntry[];
}

/** The board as one list: what the phone shows and what a screen reader gets. */
export function outline(set: MindSet): OutlineSection[] {
  return regionsInOrder(set.regions).map((region) => {
    const tops = set.cards
      .filter((card) => card.region === region.id && card.pile === undefined)
      .sort((a, b) => a.index - b.index);
    return {
      region,
      entries: tops.map((card) => ({
        card,
        pile: set.cards.filter((other) => other.pile === card.id).sort((a, b) => a.index - b.index),
      })),
    };
  });
}

/** Every card id in reading order. */
export function readingOrder(set: MindSet): string[] {
  return outline(set).flatMap((section) =>
    section.entries.flatMap((entry) => [entry.card.id, ...entry.pile.map((card) => card.id)]),
  );
}

export interface RegionPlace {
  id: string;
  col: number;
  row: number;
  cols: number;
}

/**
 * Where each region sits on a grid `columns` wide, in reading order. At the
 * full 12 columns that is exactly where the person put it. Narrower, regions
 * keep their reading order and their share of the width, packed left to right
 * and wrapping, so at one column they simply stack. Nothing stored changes:
 * widening again gives back the 12 column places.
 */
export function placeRegions(regions: readonly Region[], columns: number): RegionPlace[] {
  const ordered = regionsInOrder(regions);
  const width = Math.max(1, Math.floor(columns));
  if (width >= GRID_COLUMNS) {
    return ordered.map((region) => ({ id: region.id, col: region.col, row: region.row, cols: region.cols }));
  }
  const out: RegionPlace[] = [];
  let row = 1;
  let col = 1;
  let lastRow: number | null = null;
  for (const region of ordered) {
    const cols = Math.max(1, Math.min(width, Math.round((region.cols * width) / GRID_COLUMNS)));
    // A new grid row always starts a new packed row, so rows never interleave.
    if ((lastRow !== null && region.row !== lastRow) || col + cols - 1 > width) {
      if (col > 1) row += 1;
      col = 1;
    }
    out.push({ id: region.id, col, row, cols });
    col += cols;
    lastRow = region.row;
    if (col > width) {
      row += 1;
      col = 1;
    }
  }
  return out;
}

// ------------------------------------------------------------ first board

interface RoleRegion {
  role: VaultRole;
  name: string;
  col: number;
  row: number;
  cols: 3 | 4 | 6 | 8 | 12;
}

/** The regions a first board starts with, one per role. People is private and closed. */
const ROLE_REGIONS: readonly RoleRegion[] = [
  { role: "projects", name: "projects", col: 1, row: 1, cols: 8 },
  { role: "topics", name: "topics", col: 9, row: 1, cols: 4 },
  { role: "areas", name: "areas", col: 1, row: 2, cols: 8 },
  { role: "people", name: "people", col: 9, row: 2, cols: 4 },
];

function touched(concern: MindConcern): number {
  if (concern.touchedAt === null) return Number.NEGATIVE_INFINITY;
  const at = Date.parse(concern.touchedAt);
  return Number.isNaN(at) ? Number.NEGATIVE_INFINITY : at;
}

/** Most recently touched first; a concern with no date goes last; ties by title, then path. */
export function compareConcerns(a: MindConcern, b: MindConcern): number {
  const ta = touched(a);
  const tb = touched(b);
  if (ta !== tb) return tb > ta ? 1 : -1;
  return a.title.localeCompare(b.title, "en") || (a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
}

/** The first of each key, in order. */
function firstOf<T>(items: readonly T[], key: (item: T) => string): T[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    const at = key(item);
    if (seen.has(at)) return false;
    seen.add(at);
    return true;
  });
}

function autoCard(ref: CardRef, region: string, index: number): Card {
  return { id: cardIdFor(ref), ref, region, index, size: 1, placedBy: "auto" };
}

/**
 * The board laid out from the concerns alone, every card `auto`: a region per
 * role with its concerns newest touched first, groups merged into the concern
 * their name matches (suggested, not confirmed) and the rest in "loose", and
 * ideas already in the vault waiting in the tray.
 */
export function firstBoard(data: MindScreenData): MindSet {
  const regions: Region[] = ROLE_REGIONS.map((spec) => ({
    id: spec.role,
    name: spec.name,
    role: spec.role,
    private: spec.role === "people",
    col: spec.col,
    row: spec.row,
    cols: spec.cols,
    collapsed: spec.role === "people",
  }));
  regions.push({ id: LOOSE, name: "loose", private: false, col: 1, row: 3, cols: 12, collapsed: false });

  const empty: MindSet = { version: MIND_VERSION, regions, cards: [], tray: [], links: {}, muted: [] };
  const linked = suggestLinks(empty, data.concerns, data.groups);
  // A board holds MIND_CARD_CAP cards. The newest touched concerns, whatever
  // their role, get the places, then the groups; the rest wait in the tray in
  // the order reconcile would offer them, so nothing is lost and a later load
  // adds nothing twice.
  const concerns = firstOf(
    [...data.concerns]
      .filter((concern) => concern.path.length <= MAX_PATH && ROLE_REGIONS.some((spec) => spec.role === concern.role))
      .sort(compareConcerns),
    (concern) => concern.path,
  );
  const onBoard = new Set(concerns.slice(0, MIND_CARD_CAP).map((concern) => concern.path));
  const cards: Card[] = [];
  for (const spec of ROLE_REGIONS) {
    concerns
      .filter((concern) => concern.role === spec.role && onBoard.has(concern.path))
      .forEach((concern, index) => cards.push(autoCard({ kind: "concern", path: concern.path }, spec.role, index)));
  }
  const merged = linkedGroups(linked);
  const groups = firstOf(
    data.groups.filter((group) => !merged.has(group.id)),
    (group) => group.id,
  );
  const room = Math.max(0, MIND_CARD_CAP - cards.length);
  groups
    .slice(0, room)
    .forEach((group, index) => cards.push(autoCard({ kind: "group", id: group.id }, LOOSE, index)));
  const tray: CardRef[] = [
    ...concerns
      .filter((concern) => !onBoard.has(concern.path))
      .map((concern): CardRef => ({ kind: "concern", path: concern.path })),
    ...groups.slice(room).map((group): CardRef => ({ kind: "group", id: group.id })),
    ...data.ideas
      .filter((idea) => idea.path.length <= MAX_PATH - 8)
      .sort((a, b) => Date.parse(a.capturedAt) - Date.parse(b.capturedAt) || (a.path < b.path ? -1 : 1))
      .map((idea): CardRef => ({
        kind: "idea",
        id: `vault:${idea.path}`,
        text: idea.text.slice(0, MAX_TEXT),
        path: idea.path,
      })),
  ];
  return settle({ ...linked, cards, tray });
}

// ------------------------------------------------------------- reconcile

/**
 * Bring a saved board up to date with what the source knows, without moving
 * anything: concerns, groups and vault ideas the board has never had are added
 * to the end of the tray (concerns newest touched first), and new concerns get
 * their name-match suggestion. Nothing on the board moves, nothing is removed
 * (a card whose thing is gone is shown as missing, not taken away), and nothing
 * muted comes back. The SAME set when there is nothing new.
 */
export function reconcile(set: MindSet, data: MindScreenData): MindSet {
  const known = new Set<string>([
    ...set.cards.map((card) => refKey(card.ref)),
    ...set.tray.map((ref) => refKey(ref)),
  ]);
  // An idea is known by its vault path as well, whatever id it was typed with.
  const ideaPaths = new Set<string>();
  for (const ref of [...set.tray, ...set.cards.map((card) => card.ref)]) {
    if (ref.kind === "idea" && ref.path !== null) ideaPaths.add(ref.path);
  }
  const muted = new Set(set.muted);
  const added: CardRef[] = [];
  const offer = (ref: CardRef) => {
    const key = refKey(ref);
    if (known.has(key)) return;
    known.add(key);
    added.push(ref);
  };

  for (const concern of [...data.concerns].sort(compareConcerns)) {
    // A path longer than a board keeps would be dropped on the next load.
    if (muted.has(concern.path) || concern.path.length > MAX_PATH) continue;
    offer({ kind: "concern", path: concern.path });
  }

  const linked = suggestLinks(set, data.concerns, data.groups);
  const merged = linkedGroups(linked);
  for (const group of data.groups) {
    if (merged.has(group.id)) continue;
    offer({ kind: "group", id: group.id });
  }

  for (const idea of [...data.ideas].sort(
    (a, b) => Date.parse(a.capturedAt) - Date.parse(b.capturedAt) || (a.path < b.path ? -1 : 1),
  )) {
    if (ideaPaths.has(idea.path) || idea.path.length > MAX_PATH - 8) continue;
    ideaPaths.add(idea.path);
    offer({ kind: "idea", id: `vault:${idea.path}`, text: idea.text.slice(0, MAX_TEXT), path: idea.path });
  }

  if (added.length === 0 && linked === set) return set;
  return settle({ ...linked, tray: [...linked.tray, ...added] });
}

/** The board to show: the saved one brought up to date, else the source's own, else a first board. */
export function boardFor(saved: MindSet | null, data: MindScreenData): MindSet {
  if (saved !== null) return reconcile(saved, data);
  if (data.initial !== null) return reconcile(data.initial, data);
  return firstBoard(data);
}

// ------------------------------------------------------------------ reflow

/**
 * Put a region's `auto` cards back in their own order (newest touched first
 * for concerns, the rest after in their current order), using only the places
 * `auto` cards already hold. Every card the person placed keeps its exact
 * place. Piles are left as they are. The SAME set when already in order.
 */
export function reflowRegion(set: MindSet, region: string, data: MindScreenData): MindSet {
  const tops = set.cards
    .filter((card) => card.region === region && card.pile === undefined)
    .sort((a, b) => a.index - b.index);
  const autos = tops.filter((card) => card.placedBy === "auto");
  if (autos.length < 2) return set;
  const concerns = new Map(data.concerns.map((concern) => [concern.path, concern]));
  const rank = (card: Card): MindConcern | null =>
    card.ref.kind === "concern" ? (concerns.get(card.ref.path) ?? null) : null;
  const sorted = autos
    .map((card, at) => ({ card, at }))
    .sort((a, b) => {
      const ca = rank(a.card);
      const cb = rank(b.card);
      if (ca !== null && cb !== null) return compareConcerns(ca, cb) || a.at - b.at;
      if (ca !== null) return -1;
      if (cb !== null) return 1;
      return a.at - b.at;
    })
    .map((entry) => entry.card);
  const slots = autos.map((card) => card.index);
  const placed = new Map(sorted.map((card, at) => [card.id, slots[at]]));
  let moved = false;
  const cards = set.cards.map((card) => {
    const index = placed.get(card.id);
    if (index === undefined || index === card.index) return card;
    moved = true;
    return { ...card, index };
  });
  return moved ? { ...set, cards } : set;
}

/** Whether a card shows its concern's group (merged), and which one. */
export function mergedGroup(set: MindSet, card: Card): string | null {
  return card.ref.kind === "concern" ? groupOf(set, card.ref.path) : null;
}
