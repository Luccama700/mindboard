// Every string the Mind pane prints, and the sentences it says. Plain words, no
// em dash and no en dash. MIND_COPY holds plain strings only (tests walk its
// values); anything that takes a name is a function below it.

export const MIND_COPY = {
  /** Before the board exists at all. */
  loading: "Mind loads here.",
  /** A source that cannot read the vault at all (a local snapshot). */
  needsLive: "The Mind needs the live source.",
  board: "Mind",
  undo: "Undo",
  nothingToUndo: "Nothing to undo",
  newRegion: "New region",
  regionName: "Name the region",
  makeRegion: "Make it",
  room: "Room view",
  tray: "Tray",
  trayEmpty: "Nothing waiting. New things land here until you give them a place.",
  locked:
    "This board was saved by a newer Mindboard. It is kept as it was, and changes made here last until you leave.",
  unreadable:
    "The saved board could not be read, so this one starts fresh. A copy of the old text is kept in this browser.",
  privateHidden: "Private",
  /** What room view says in place of a private card's name. */
  privateCard: "a private card",
  /** The tray in room view: what waits there is not named. */
  trayHidden: "More waits here, shown outside room view.",
  toTray: "Back to the tray",
  closed: "Closed",
  cardMenu: "Card menu",
  regionMenu: "Region menu",
  moveTo: "Move to...",
  placeIn: "Place in...",
  pileWith: "Pile with...",
  unpile: "Take out of the pile",
  mute: "Mute",
  linkGroup: "Link a group",
  changeLink: "Link to group...",
  keepLink: "Keep this link",
  clearLink: "Clear link",
  /** On a card swiped far enough to the left. */
  swipeReady: "Let go",
  close: "Close",
  open: "Open",
  collapse: "Close region",
  makePrivate: "Private in room view",
  makePublic: "Show in room view",
  moveUp: "Move up",
  moveDown: "Move down",
  wider: "Wider",
  narrower: "Narrower",
  putDown: "Put it down",
  putDownHint: "A thought, in your words",
  /** The way to that field from the top of a narrow board, where it is many screens down. */
  toPutDown: "Write a thought",
  picked: "Picked up. Arrows move it, Space drops it, Esc cancels.",
  cancelled: "Move cancelled.",
  /** A drop that leaves the card where it was. */
  putBack: "Put back",
  /** An arrow that has nowhere further to go. */
  edge: "No further that way.",
  nothingToPile: "No card on screen after this one to pile onto.",
  muted: "Muted",
  mutedHint: "Muted things are never offered again until you unmute them.",
  unmute: "Unmute",
  remove: "Remove from the board",
  rename: "Rename",
  removeRegion: "Take the region away",
  startOver: "Start over here",
  startOverAsk: "The newer board is copied aside in this browser, and this one is saved over it.",
  refused: "Saving comes in a later stage.",
  noGroups: "No groups to link yet.",
  /** Undo pressed after another tab saved the board. */
  undoElsewhere: "Another tab changed the board, so Undo starts again from here.",
  /** A place or a pile from the tray refused by the board's cap (parse.ts MIND_CARD_CAP). */
  full: "The board is full at 150 cards. Mute one or put one back in the tray first.",
  /** Taking away a private region would file its cards in loose, for everyone to see. */
  privateKeeps: "This region is private and still has cards. Move them out first, or make it public.",
  /** Shown while the browser refuses to save. */
  unsaved: "This browser is not saving the board. Changes last until you leave this page.",
  /** A change that could not be made on the board another tab saved. */
  changedElsewhere: "Another tab changed the board. Nothing moved here: this is the newer one.",
  unreadSince: "vault not seen since",
  unreadNever: "vault not read yet",
} as const;

/** The search for a card whose note is not at its path any more. */
export const FIND_COPY = {
  open: "Find where it moved...",
  title: "Where is it now?",
  field: "The note's name",
  none: "No note by that name on the desk. It may be in a folder the Mind does not read, or it already has a card.",
  close: "Close",
} as const;

export function foundSentence(title: string): string {
  return `Found ${title}. The card points at it again.`;
}

export function fileLabel(region: string): string {
  return `File in ${region}`;
}

export function pileLabel(title: string): string {
  return `Pile with ${title}`;
}

export function undoLabel(step: string): string {
  return `Undo: ${step}`;
}

export function movedSentence(title: string, region: string, at: number, of: number): string {
  return `Moved ${title} to ${region}, ${at} of ${of}.`;
}

/** What letting go of a held region will do, on the wide grid. */
export function regionRowLabel(row: number, last: number): string {
  return row > last ? "A new row at the end" : `Row ${row}`;
}

/** And where regions are stacked. */
export function regionOrderLabel(before: string | null): string {
  return before === null ? "At the end" : `Before ${before}`;
}

/** A width of the grid, in words. */
export const REGION_WIDTHS: Readonly<Record<number, string>> = {
  3: "A quarter wide",
  4: "A third wide",
  6: "Half wide",
  8: "Two thirds wide",
  12: "Full width",
};

export function resizedSentence(name: string, cols: number): string {
  return `${name} is now ${(REGION_WIDTHS[cols] ?? "changed").toLowerCase()}.`;
}

export function regionMovedSentence(name: string, at: number, of: number): string {
  return `Moved ${name}, now ${at} of ${of}.`;
}

export function unmutedSentence(title: string): string {
  return `Unmuted ${title}. It waits in the tray.`;
}

/** Where a card held on the keyboard would drop now. */
export function heldSentence(region: string, at: number, of: number): string {
  return `Over ${region}, ${at} of ${of}.`;
}

export function piledSentence(title: string, onto: string): string {
  return `Piled ${title} with ${onto}.`;
}

export function undidSentence(step: string): string {
  return `Undid: ${step}.`;
}

/** Undo in room view, for a step that names a private card. */
export const UNDO_PRIVATE = "a change to a private card";

/** Cards a newer build made: kept on the board, not drawn. */
export function keptNote(count: number): string {
  return count === 1
    ? "1 card here was made by a newer Mindboard. It is kept, and shows once this one is updated."
    : `${count} cards here were made by a newer Mindboard. They are kept, and show once this one is updated.`;
}

export function pileCount(count: number): string {
  return count === 1 ? "1 more in this pile" : `${count} more in this pile`;
}

export function cardCount(count: number): string {
  return count === 1 ? "1 card" : `${count} cards`;
}
