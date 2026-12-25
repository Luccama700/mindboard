// The shapes the Mind is written against: the board a person arranges, and the
// things its cards point at.
//
// TWO KINDS OF VALUE, KEPT APART. A `MindSet` is the browser's own: where the
// person put each card, which regions there are, what waits in the tray. It is
// saved, under "mb-v2-mind". A `MindScreenData` is what the source knows about
// the things the cards point at (a note's title, a group's next task, when the
// vault was last read). It is handed down with the desk on every request and
// never saved. A card's state (live, changed, done, missing, unread) is worked
// out from the two together each time it is drawn, so it is never saved either.
// What the set keeps for that is each card's `seen`: the item's title and date
// as the person last saw them on the board, which is what "changed" is measured
// against and the last known title an "unread" card shows.
//
// A CARD IS A REFERENCE, NEVER A COPY, except for an idea before it has been
// written to the vault. Moving or removing a card never changes the thing it
// points at.
//
// A POSITION IS A REGION AND AN ORDER, NEVER PIXELS. Regions sit on a 12 column
// grid when the container is wide enough and stack in reading order (row, then
// col) when it is not; cards flow in `index` order inside their region either
// way. Nothing is rewritten when the container narrows, so widening it again
// restores the grid exactly.
//
// Types only. No behaviour, no imports of anything but other types, so every
// module (the pure engine, the pane, the fixtures) can import it freely.

import type { DateKey, Instant } from "../types";

// ------------------------------------------------------------------- roles

/**
 * The part of the vault a concern lives in. The folder each role maps to is
 * read from one role map (VAULT_LAYOUT), never written into code, and `people`
 * is never pointed anywhere but the top level People folder.
 */
export type VaultRole = "people" | "projects" | "areas" | "topics";

// -------------------------------------------------------------- references

/** A note in one of the role folders: a project, a person, an area, a topic. */
export interface ConcernRef {
  kind: "concern";
  /** The note's path in the vault, as `listVaultNotePaths` gives it. */
  path: string;
}

/** A task group. */
export interface GroupRef {
  kind: "group";
  id: string;
}

/** One task, pinned by hand. */
export interface TaskRef {
  kind: "task";
  id: string;
}

/** One calendar event, pinned by hand. */
export interface EventRef {
  kind: "event";
  id: string;
}

/** A quest lane, pinned by hand. */
export interface LaneRef {
  kind: "lane";
  key: string;
}

/** A money line (an account, a bill), pinned by hand. Never on a default board. */
export interface MoneyRef {
  kind: "money";
  id: string;
}

/** Any other vault note, pinned by hand. A stream note shows its title only. */
export interface NoteRef {
  kind: "note";
  path: string;
}

/**
 * An idea typed on the board. The one card that carries its own words: until
 * it is written to the vault (stage 3, through capture_to_brain) the words are
 * all there is, and `path` is null. Once written, `path` is the capture note.
 */
export interface IdeaRef {
  kind: "idea";
  /** Minted in the browser when the idea is typed; never reused. */
  id: string;
  text: string;
  path: string | null;
}

export type CardRef =
  | ConcernRef
  | GroupRef
  | TaskRef
  | EventRef
  | LaneRef
  | MoneyRef
  | NoteRef
  | IdeaRef;

export type CardKind = CardRef["kind"];

// ------------------------------------------------------------ the board

/** The widths a region may take on the 12 column grid. */
export type RegionCols = 3 | 4 | 6 | 8 | 12;

export interface Region {
  id: string;
  name: string;
  /** The role this region gathers by default, or none for one the person made. */
  role?: VaultRole;
  /**
   * Private in room view: its titles are never shown there. A private region
   * opens closed on every device.
   */
  private: boolean;
  /** Column, 1 to 12, on the region grid. */
  col: number;
  /** Row, from 1, on the region grid. */
  row: number;
  cols: RegionCols;
  collapsed: boolean;
}

/**
 * An item's title and date as the person last saw them on the board: when the
 * card was placed, or when they last took in a change it showed. Kept on the
 * card because the source only ever says what the item is now.
 */
export interface CardSeen {
  title: string;
  /** The item's date (a task's due day, an event's day), or null when it has none. */
  on: DateKey | null;
}

export interface Card {
  id: string;
  ref: CardRef;
  /** The region it is filed in: one of the set's region ids. */
  region: string;
  /** Its place in the region's reading order, from 0. */
  index: number;
  /** The card it is piled with, when it is in a pile. */
  pile?: string;
  size: 1 | 2;
  /**
   * Who put it there. The system may reflow an `auto` card inside its region;
   * a `user` card is never moved by anything but the person.
   */
  placedBy: "user" | "auto";
  /**
   * The item as last seen here, for the "changed" and "unread" states. Absent
   * on a card saved before it was kept, or on an idea, which carries its own
   * words. What such a card reads as is the Mind engine's to settle.
   */
  seen?: CardSeen;
}

/**
 * The whole board, as the browser saves it under "mb-v2-mind". Room view is
 * not in it: that is per device, under "mb-v2-room".
 */
export interface MindSet {
  version: 1;
  regions: Region[];
  cards: Card[];
  /** New things nobody has placed yet, oldest first. */
  tray: CardRef[];
  /**
   * Concern path to the one task group it is linked to, stored so it is not
   * guessed afresh on every render. How a suggested ("linked by name") or a
   * cleared link is told apart is the Mind engine's to settle.
   */
  links: Record<string, string>;
  /** Concern paths the person muted: not offered as cards again. */
  muted: string[];
  /**
   * Cards and tray things of a kind this build does not know (a newer build
   * made them), exactly as they were stored. Never drawn and never changed,
   * only counted, and written back on every save. Absent when there are none.
   */
  kept?: MindKept;
}

/** What a newer build put on the board that this one cannot read, as stored. */
export interface MindKept {
  cards: readonly unknown[];
  tray: readonly unknown[];
}

// ---------------------------------------------------------- card states

/**
 * What a card says about the thing it points at. Worked out when it is drawn,
 * never saved:
 * - live: read, and the same as the card's `seen`
 * - changed: its title or date differ from the card's `seen`
 * - done: the task is finished (shown faded, never removed by itself)
 * - missing: deleted, or the vault path no longer resolves
 * - unread: the source is not answering; `seen.title` is shown
 */
export type CardState = "live" | "changed" | "done" | "missing" | "unread";

// ------------------------------------------------- what the source knows

/** The first line under a note's `## Now` heading, and the date beside it. */
export interface NextStep {
  text: string;
  on: DateKey | null;
}

/** A note in a role folder, as the source read it. */
export interface MindConcern {
  path: string;
  title: string;
  role: VaultRole;
  /** When the note last changed, or null when the source cannot say. */
  touchedAt: Instant | null;
  /** From the note's `## Now` block, or null when it has none. */
  nextStep: NextStep | null;
}

/** A task group, as the source read it. */
export interface MindGroup {
  id: string;
  name: string;
  /** The group's colour, shown as a dot before its name. */
  color: string;
  openCount: number;
  /** The title of the next open task, or null when none is open. */
  nextTask: string | null;
  /**
   * That task's id, so a "Plan for" drop plans the task itself and never
   * matches it by title (Task G). Optional: a source that does not give it
   * leaves the drop with nothing to plan, and the drop says so.
   */
  nextTaskId?: string | null;
  /** The calendar its events come from, or null. */
  calendarId: string | null;
}

/** An idea already written to the vault, as the source read it. */
export interface MindIdea {
  path: string;
  text: string;
  capturedAt: Instant;
}

/**
 * What the desk is handed for the Mind. Null on the desk when the source cannot
 * speak about the vault at all (a local snapshot), and the pane then says so.
 */
export interface MindScreenData {
  /** When the vault was last read, or null when it never has been. */
  vaultReadAt: Instant | null;
  concerns: MindConcern[];
  groups: MindGroup[];
  ideas: MindIdea[];
  /**
   * The board to start from when the browser has none saved: the sample's own
   * on fixtures, null when the board should be laid out from the concerns.
   */
  initial: MindSet | null;
  /**
   * True only for the invented sample. Said by the source, never guessed from
   * `initial`: it decides Reset sample, the "Sample, not saved" plan, and the
   * storage key the board is kept under (store.ts `mindKeyFor`).
   */
  sample?: boolean;
  /**
   * An opaque name for the account, on the live source only. The board is kept
   * under a key of its own per account (store.ts `mindKeyFor`), so two people
   * who sign in on one browser never see each other's.
   */
  account?: string;
  /** Why there is nothing from the vault, when there is nothing. Absent when it was read. */
  vault?: "not-connected" | "unread";
  /** True when the task groups could not be read: a group's card is then unread, never "deleted". */
  groupsUnread?: boolean;
  /**
   * The thoughts this browser has written to the vault. Added in the browser
   * (live.ts `withFreshIdeas`), never by a source: the board points a thought
   * typed here at the note it became, whatever Undo does to the board.
   */
  written?: readonly WrittenIdea[];
}

/** A thought written down from the board: the idea it was typed as, and its note. */
export interface WrittenIdea {
  id: string;
  path: string;
  text: string;
  at: Instant;
}
