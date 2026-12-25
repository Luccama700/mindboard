// Reading and writing the board the browser keeps under "mb-v2-mind".
//
// TOLERANT, AND IT NEVER LOSES ANYTHING. Whatever comes out of storage is read
// key by key from an allow list, so a stray key is dropped and a bad value is
// mended rather than taken as a reason to start over. A card whose region is
// gone is filed in "loose", not thrown away; a pile that points nowhere is
// undone, not deleted; an idea keeps its words. The one thing the parser
// refuses to mend is a board it cannot read at all.
//
// A BOARD OF ANOTHER VERSION IS NOT NOTHING. A stored value whose `version` is
// anything but this build's (newer, older, a string), or a board of this
// version whose containers are of the wrong kind, comes back as "foreign":
// kept, unread, and never written over by `saveMind` (store.ts) unless the
// person asks to start over. The tile store learned this the hard way: a value
// it could not read came back as the empty desk and was saved over at the next
// change (tiles/store.ts parseTileSet, guarded since by persist.ts otherVersion).
//
// A CARD OF A KIND THIS BUILD DOES NOT KNOW IS KEPT TOO. A newer build can put
// a new kind of card on a board of this same version. Such a card (or tray
// thing) is set aside as it was stored (`MindSet.kept`), never drawn, and
// written back with every save, so opening the board here loses nothing.
//
// `settle` is the canonical form every op in store.ts ends with, so a board
// read from storage and a board an op made are the same shape: regions without
// overlaps and with a "loose" region, cards numbered 0.. in each region and in
// each pile, every pile one level deep, and the tray holding nothing already on
// the board. It returns the SAME object when the board is already settled.
//
// Pure: no clock, no randomness, no storage. Imports types only.

import type {
  Card,
  CardRef,
  MindKept,
  MindSet,
  Region,
  RegionCols,
  VaultRole,
} from "./types";

export const MIND_VERSION = 1;

/** The region every board has, where whatever has no other place is filed. */
export const LOOSE = "loose";

/** A board this big offers to split itself rather than take more cards. */
export const MIND_CARD_CAP = 150;

export const REGION_COLS: readonly RegionCols[] = [3, 4, 6, 8, 12];
export const GRID_COLUMNS = 12;
/** Rows past this are folded back: no board is that tall, and it bounds the work. */
export const MAX_ROW = 400;

const VAULT_ROLES: readonly VaultRole[] = ["people", "projects", "areas", "topics"];

/** The longest id, path, region name and idea a board keeps. The ops hold to them too. */
export const MAX_ID = 512;
export const MAX_PATH = 1024;
const MAX_NAME = 80;
export const MAX_TEXT = 4000;
/** A card's id is its thing's key: a kind and a colon before the id or path. */
const MAX_CARD_ID = MAX_PATH + 16;

export const EMPTY_MIND: MindSet = Object.freeze({
  version: MIND_VERSION,
  regions: Object.freeze([looseRegion(1)]) as unknown as Region[],
  cards: Object.freeze([]) as unknown as Card[],
  tray: Object.freeze([]) as unknown as CardRef[],
  links: Object.freeze({}) as Record<string, string>,
  muted: Object.freeze([]) as unknown as string[],
}) as MindSet;

// ----------------------------------------------------------------- helpers

function own(value: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(value, key);
}

/** A plain object, or null. Never an array and never anything else. */
function plain(value: unknown): Record<string, unknown> | null {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function field(value: Record<string, unknown>, key: string): unknown {
  return own(value, key) ? value[key] : undefined;
}

function text(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  if (value.length === 0 || value.length > max) return null;
  return value;
}

function int(value: unknown, fallback: number, low: number, high: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.max(low, Math.min(high, Math.round(value)));
}

export function looseRegion(row: number): Region {
  return {
    id: LOOSE,
    name: "loose",
    private: false,
    col: 1,
    row,
    cols: 12,
    collapsed: false,
  };
}

// -------------------------------------------------------------- references

/** One string per thing a card can point at. Two refs with one key are one thing. */
export function refKey(ref: CardRef): string {
  switch (ref.kind) {
    case "concern":
    case "note":
      return `${ref.kind}:${ref.path}`;
    case "lane":
      return `lane:${ref.key}`;
    default:
      return `${ref.kind}:${ref.id}`;
  }
}

/** A card's id is its thing's key: one card per thing, the same on every device. */
export const cardIdFor = refKey;

export function parseRef(value: unknown): CardRef | null {
  const stored = plain(value);
  if (stored === null) return null;
  const kind = field(stored, "kind");
  switch (kind) {
    case "concern":
    case "note": {
      const path = text(field(stored, "path"), MAX_PATH);
      return path === null ? null : { kind, path };
    }
    case "group":
    case "task":
    case "event":
    case "money": {
      const id = text(field(stored, "id"), MAX_ID);
      return id === null ? null : { kind, id };
    }
    case "lane": {
      const key = text(field(stored, "key"), MAX_ID);
      return key === null ? null : { kind, key };
    }
    case "idea": {
      // Room for "vault:" before a capture note's path (arrange.ts).
      const id = text(field(stored, "id"), MAX_PATH + 8);
      const words = field(stored, "text");
      if (id === null || typeof words !== "string" || words.length > MAX_TEXT) return null;
      const rawPath = field(stored, "path");
      const path = rawPath === null || rawPath === undefined ? null : text(rawPath, MAX_PATH);
      // An idea whose words are blank and that was never written is nothing.
      if (words.trim() === "" && path === null) return null;
      return { kind, id, text: words, path };
    }
    default:
      return null;
  }
}

/** The kinds `parseRef` reads. Any other named kind is a newer build's. */
const KNOWN_KINDS: ReadonlySet<string> = new Set<CardRef["kind"]>([
  "concern",
  "group",
  "task",
  "event",
  "lane",
  "money",
  "note",
  "idea",
]);

/** The most strange things kept from one list, and the longest one may be as text. */
const MAX_KEPT = 300;
const MAX_KEPT_TEXT = 8000;

/** Whether a stored reference is of a kind only a newer build knows. */
function strangeRef(value: unknown): boolean {
  const stored = plain(value);
  if (stored === null) return false;
  const kind = field(stored, "kind");
  return typeof kind === "string" && kind !== "" && !KNOWN_KINDS.has(kind);
}

/** The entries of a stored list whose reference this build does not know, as they were stored. */
function strangeOf(list: readonly unknown[], refOf: (entry: unknown) => unknown): unknown[] {
  return list
    .filter((entry) => strangeRef(refOf(entry)) && JSON.stringify(entry).length <= MAX_KEPT_TEXT)
    .slice(0, MAX_KEPT);
}

/** How many things on the board only a newer build can show. */
export function keptCount(set: MindSet): number {
  return set.kept === undefined ? 0 : set.kept.cards.length + set.kept.tray.length;
}

function plainRef(ref: CardRef): CardRef {
  switch (ref.kind) {
    case "concern":
    case "note":
      return { kind: ref.kind, path: ref.path };
    case "lane":
      return { kind: "lane", key: ref.key };
    case "idea":
      return { kind: "idea", id: ref.id, text: ref.text, path: ref.path };
    default:
      return { kind: ref.kind, id: ref.id };
  }
}

// ----------------------------------------------------------------- regions

/** The allowed width nearest above a value, or the full grid. */
export function snapCols(value: number): RegionCols {
  for (const cols of REGION_COLS) if (value <= cols) return cols;
  return 12;
}

function parseRegion(value: unknown): Region | null {
  const stored = plain(value);
  if (stored === null) return null;
  const id = text(field(stored, "id"), MAX_ID);
  if (id === null) return null;
  const rawName = field(stored, "name");
  const name =
    typeof rawName === "string" && rawName.trim() !== "" ? rawName.trim().slice(0, MAX_NAME) : id;
  const rawRole = field(stored, "role");
  const role = VAULT_ROLES.find((known) => known === rawRole);
  const rawPrivate = field(stored, "private");
  const isPrivate = typeof rawPrivate === "boolean" ? rawPrivate : role === "people";
  const cols = snapCols(int(field(stored, "cols"), 12, 1, 12));
  const col = Math.min(int(field(stored, "col"), 1, 1, 12), GRID_COLUMNS - cols + 1);
  const row = int(field(stored, "row"), 1, 1, MAX_ROW);
  const rawCollapsed = field(stored, "collapsed");
  // A private region opens closed unless the board says otherwise.
  const collapsed = typeof rawCollapsed === "boolean" ? rawCollapsed : isPrivate;
  const region: Region = { id, name, private: isPrivate, col, row, cols, collapsed };
  if (role !== undefined) region.role = role;
  return region;
}

/** A region kept inside the grid: an allowed width, its column inside 1..12, a row from 1. */
function onGrid(region: Region): Region {
  const cols = REGION_COLS.includes(region.cols) ? region.cols : snapCols(region.cols);
  const col = Math.max(1, Math.min(GRID_COLUMNS - cols + 1, Math.round(region.col) || 1));
  const row = Math.max(1, Math.min(MAX_ROW * 2, Math.round(region.row) || 1));
  return cols === region.cols && col === region.col && row === region.row ? region : { ...region, col, row, cols };
}

/** Reading order: row, then column, then id so a tie is never left to chance. */
export function compareRegions(a: Region, b: Region): number {
  return a.row - b.row || a.col - b.col || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

function overlaps(a: Region, b: Region): boolean {
  return a.row === b.row && a.col < b.col + b.cols && b.col < a.col + a.cols;
}

/**
 * Regions with no two sharing a cell. The ones named in `first` keep their
 * place and the rest give way, in reading order, each moving down a row at a
 * time until it fits. Everything else stays exactly where it was.
 */
export function settleRegions(regions: readonly Region[], first: readonly string[] = []): Region[] {
  const placed: Region[] = [];
  const order = [...regions].sort((a, b) => {
    const fa = first.includes(a.id) ? 0 : 1;
    const fb = first.includes(b.id) ? 0 : 1;
    return fa - fb || compareRegions(a, b);
  });
  const moved = new Map<string, Region>();
  for (const region of order) {
    let row = region.row;
    while (placed.some((other) => overlaps({ ...region, row }, other)) && row < MAX_ROW * 2) row += 1;
    const next = row === region.row ? region : { ...region, row };
    placed.push(next);
    moved.set(region.id, next);
  }
  // Keep the caller's array order; only the rows may have changed.
  return regions.map((region) => moved.get(region.id) as Region);
}

// ------------------------------------------------------------------ cards

function parseCard(value: unknown): Card | null {
  const stored = plain(value);
  if (stored === null) return null;
  const id = text(field(stored, "id"), MAX_CARD_ID);
  const ref = parseRef(field(stored, "ref"));
  if (id === null || ref === null) return null;
  const region = text(field(stored, "region"), MAX_ID) ?? LOOSE;
  const rawIndex = field(stored, "index");
  const index = typeof rawIndex === "number" && Number.isFinite(rawIndex) ? rawIndex : Number.MAX_SAFE_INTEGER;
  const pile = text(field(stored, "pile"), MAX_CARD_ID);
  const size = field(stored, "size") === 2 ? 2 : 1;
  // A card that does not say who placed it is treated as the person's: the
  // system never moves a card it cannot prove it placed itself.
  const placedBy = field(stored, "placedBy") === "auto" ? "auto" : "user";
  const card: Card = { id, ref, region, index, size, placedBy };
  if (pile !== null && pile !== id) card.pile = pile;
  return card;
}

/**
 * Cards in canonical form against a set of regions: one card per id and per
 * thing, every card in a region that exists, every pile one level deep and in
 * one region, and indices 0.. among each region's piles and loose cards and
 * within each pile. Ties are broken by the array order, so a caller places a
 * card between two others by giving it a half index.
 */
export function settleCards(cards: readonly Card[], regionIds: ReadonlySet<string>): Card[] {
  const seenIds = new Set<string>();
  const seenRefs = new Set<string>();
  const kept: Card[] = [];
  for (const card of cards) {
    const key = refKey(card.ref);
    if (seenIds.has(card.id) || seenRefs.has(key)) continue;
    seenIds.add(card.id);
    seenRefs.add(key);
    kept.push(regionIds.has(card.region) ? card : { ...card, region: LOOSE });
  }

  const byId = new Map(kept.map((card) => [card.id, card]));
  // Follow a pile to the card at its bottom; a cycle or a dead end undoes it.
  const rootOf = (card: Card): string | null => {
    const seen = new Set<string>([card.id]);
    let at = card.pile;
    while (at !== undefined) {
      const next = byId.get(at);
      if (next === undefined || seen.has(at)) return null;
      if (next.pile === undefined) return next.id;
      seen.add(at);
      at = next.pile;
    }
    return null;
  };
  const roots = new Map<string, string | null>();
  for (const card of kept) roots.set(card.id, card.pile === undefined ? null : rootOf(card));

  const order = new Map(kept.map((card, at) => [card.id, at]));
  const byIndex = (a: Card, b: Card) =>
    a.index - b.index || (order.get(a.id) as number) - (order.get(b.id) as number);

  const out = new Map<string, Card>();
  const regionOf = (card: Card): string => {
    const root = roots.get(card.id);
    return root === null || root === undefined ? card.region : (byId.get(root) as Card).region;
  };
  const groups = new Map<string, Card[]>();
  for (const card of kept) {
    const root = roots.get(card.id);
    const group = root === null || root === undefined ? `r:${regionOf(card)}` : `p:${root}`;
    const list = groups.get(group) ?? [];
    list.push(card);
    groups.set(group, list);
  }
  for (const list of groups.values()) {
    list.sort(byIndex).forEach((card, index) => {
      const root = roots.get(card.id);
      const region = regionOf(card);
      const same =
        card.index === index &&
        card.region === region &&
        (root === null ? card.pile === undefined : card.pile === root);
      if (same) {
        out.set(card.id, card);
        return;
      }
      const next: Card = { ...card, region, index };
      if (root === null || root === undefined) delete next.pile;
      else next.pile = root;
      out.set(card.id, next);
    });
  }
  return kept.map((card) => out.get(card.id) as Card);
}

// ------------------------------------------------------------- the board

/**
 * The board in canonical form (see the file note). The SAME object when it
 * already is, so an op that changes nothing is easy to tell apart.
 */
export function settle(set: MindSet): MindSet {
  let regions = set.regions;
  const regionIds = new Set<string>();
  const uniqueRegions: Region[] = [];
  for (const region of regions) {
    if (regionIds.has(region.id)) continue;
    regionIds.add(region.id);
    uniqueRegions.push(onGrid(region));
  }
  if (!regionIds.has(LOOSE)) {
    const below = uniqueRegions.reduce((row, region) => Math.max(row, region.row), 0) + 1;
    uniqueRegions.push(looseRegion(Math.min(below, MAX_ROW)));
    regionIds.add(LOOSE);
  }
  const settledRegions = settleRegions(uniqueRegions);
  if (!sameList(settledRegions, set.regions)) regions = settledRegions;

  const settledCards = settleCards(set.cards, regionIds);
  const cards = sameList(settledCards, set.cards) ? set.cards : settledCards;

  const onBoard = new Set(cards.map((card) => refKey(card.ref)));
  const trayKeys = new Set<string>();
  const settledTray = set.tray.filter((ref) => {
    const key = refKey(ref);
    if (onBoard.has(key) || trayKeys.has(key)) return false;
    trayKeys.add(key);
    return true;
  });
  const tray = settledTray.length === set.tray.length ? set.tray : settledTray;

  const settledMuted = [...new Set(set.muted)];
  const muted = settledMuted.length === set.muted.length ? set.muted : settledMuted;

  if (regions === set.regions && cards === set.cards && tray === set.tray && muted === set.muted) {
    return set;
  }
  const out: MindSet = { version: MIND_VERSION, regions, cards, tray, links: set.links, muted };
  if (set.kept !== undefined) out.kept = set.kept;
  return out;
}

function sameList<T>(a: readonly T[], b: readonly T[]): boolean {
  return a.length === b.length && a.every((item, at) => item === b[at]);
}

function parseLinks(value: unknown): Record<string, string> {
  const stored = plain(value);
  const out: Record<string, string> = {};
  if (stored === null) return out;
  for (const key of Object.keys(stored)) {
    if (key.length === 0 || key.length > MAX_PATH) continue;
    const group = stored[key];
    if (typeof group !== "string" || group.length > MAX_ID + 1) continue;
    // "" is a cleared link, "?id" a suggested one, "id" a confirmed one (links.ts).
    if (group === "?") continue;
    out[key] = group;
  }
  return out;
}

/** What storage held: nothing to read, a board, or a board this build must leave alone. */
export type MindRead =
  | { kind: "none" }
  | { kind: "board"; set: MindSet }
  | { kind: "foreign"; text: string };

/**
 * A stored value as a board, or null when it is not a board this build can
 * read: not an object, a `version` other than this build's, or one of the
 * board's containers present but of the wrong kind. A container that is simply
 * absent reads as empty.
 */
export function parseMindSet(value: unknown): MindSet | null {
  const stored = plain(value);
  if (stored === null || field(stored, "version") !== MIND_VERSION) return null;
  const lists = ["regions", "cards", "tray", "muted"] as const;
  for (const key of lists) {
    const list = field(stored, key);
    if (list !== undefined && !Array.isArray(list)) return null;
  }
  const rawLinks = field(stored, "links");
  if (rawLinks !== undefined && plain(rawLinks) === null) return null;

  const listOf = (key: (typeof lists)[number]) => (field(stored, key) as unknown[] | undefined) ?? [];
  const regions = listOf("regions")
    .map(parseRegion)
    .filter((region): region is Region => region !== null);
  const cards = listOf("cards")
    .map(parseCard)
    .filter((card): card is Card => card !== null);
  const tray = listOf("tray")
    .map(parseRef)
    .filter((ref): ref is CardRef => ref !== null);
  const muted = listOf("muted").filter(
    (path): path is string => typeof path === "string" && path.length > 0 && path.length <= MAX_PATH,
  );
  const kept: MindKept = {
    cards: strangeOf(listOf("cards"), (card) => field(plain(card) ?? {}, "ref")),
    tray: strangeOf(listOf("tray"), (ref) => ref),
  };
  const set: MindSet = {
    version: MIND_VERSION,
    regions,
    cards,
    tray,
    links: parseLinks(rawLinks),
    muted,
  };
  if (kept.cards.length > 0 || kept.tray.length > 0) set.kept = kept;
  return settle(set);
}

/** Whatever storage gave back, read: see `MindRead`. */
export function readMind(stored: string | null): MindRead {
  if (stored === null) return { kind: "none" };
  let value: unknown;
  try {
    value = JSON.parse(stored) as unknown;
  } catch {
    return { kind: "none" };
  }
  const object = plain(value);
  if (object === null) return { kind: "none" };
  // An object that does not even say it is a board is not one of ours.
  if (!own(object, "version")) return { kind: "none" };
  const set = parseMindSet(object);
  return set === null ? { kind: "foreign", text: stored } : { kind: "board", set };
}

/**
 * The board as stored: allow-listed keys only, in a fixed order, and after
 * them whatever a newer build stored that this one only keeps.
 */
export function serializeMindSet(set: MindSet): string {
  const plainSet = {
    version: MIND_VERSION,
    regions: set.regions.map((region) => {
      const out: Record<string, unknown> = { id: region.id, name: region.name };
      if (region.role !== undefined) out.role = region.role;
      out.private = region.private;
      out.col = region.col;
      out.row = region.row;
      out.cols = region.cols;
      out.collapsed = region.collapsed;
      return out;
    }),
    cards: [...set.cards.map((card) => {
      const out: Record<string, unknown> = {
        id: card.id,
        ref: plainRef(card.ref),
        region: card.region,
        index: card.index,
      };
      if (card.pile !== undefined) out.pile = card.pile;
      out.size = card.size;
      out.placedBy = card.placedBy;
      return out;
    }), ...(set.kept?.cards ?? [])],
    tray: [...set.tray.map(plainRef), ...(set.kept?.tray ?? [])],
    links: Object.fromEntries(Object.keys(set.links).sort().map((key) => [key, set.links[key]])),
    muted: [...set.muted],
  };
  return JSON.stringify(plainSet);
}
