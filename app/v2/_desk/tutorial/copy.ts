// Every word the tutorial, the hints, the heads-up line and the Elsewhere rail
// say (PLAN.md sections 4.1, 6 and 7). Plain sentences, no streaks, no points,
// no em or en dashes. Times are filled in at run time, never written here.

import type { PaneId } from "@/app/lib/v2/tiles";

/** The three moves, in order. */
export type MoveStep = "file" | "pile" | "undo";

export const MOVE_STEPS: readonly MoveStep[] = ["file", "pile", "undo"];

export const MOVES_COPY = {
  /** The offer, once, on the first visit to the Mind. */
  title: "Three moves",
  offer: "Three moves teach the whole board. It takes a minute.",
  /** The offer on a desk with the person's own things on it. */
  offerOwn: "Three moves teach the whole board. You try them on a small made up one, and yours stays as it is.",
  showMe: "Show me",
  notNow: "Not now",
  skip: "Skip",
  close: "Close",
  /** Puts the keyboard (and the screen) on the thing the step is about. */
  goTo: "Take me to it",
  /** "Move 1 of 3". */
  counter: "Move {n} of 3",
  steps: {
    file: {
      wide: "Drag Short film from the tray into making.",
      phone: "In the tray, tap Place in... on Short film, then pick making.",
      other: "Or press Place in... on it and pick making.",
    },
    pile: {
      wide: "Drop the idea on Short film to pile them.",
      phone: "Tap the idea's \u22EF menu, pick Pile with..., then Short film.",
      other: "Or press p on the idea to pile it on the next card.",
    },
    undo: {
      wide: "Press Undo.",
      phone: "Press Undo.",
      other: "Or press z on the board.",
    },
  } satisfies Record<MoveStep, { wide: string; phone: string; other: string }>,
  /**
   * Move 1 when it is replayed and Short film is already on the board: any
   * card filed into another region finishes it, so the step never asks for
   * what is already done.
   */
  fileAgain: {
    wide: "Drag any card into another region.",
    phone: "Tap a card's \u22EF menu, pick Move to..., then another region.",
    other: "Or press Space on a card, the arrows, then Space.",
  },
  /**
   * Move 2 when Short film or the idea is not a card of its own on the board
   * (move 1 was done with another card, or one is in a pile already): any pile
   * finishes it, so the step never names a card that cannot be picked.
   */
  pileAny: {
    wide: "Drop any card on another to pile them.",
    phone: "Tap a card's \u22EF menu, pick Pile with..., then another card.",
    other: "Or press p on a card to pile it on the next one.",
  },
  /** Said when a move is done, for the desk's one live region. */
  stepDone: "Move {n} done.",
  closing: "That's the whole trick. Everything else is a pane. Press ? any time.",
  /** The closing line and button on the practice board. */
  closingOwn: "That's the whole trick, and your own board works the same way. Press ? any time.",
  closeOwn: "Go to my desk",
  skipped: "Skipped. Press ? any time to see the three moves again.",
} as const;

/** The practice board (practice.tsx): the moves on invented things, over a live desk. */
export const PRACTICE_COPY = {
  title: "Practice board",
  line: "Everything here is made up. Nothing you do here touches your own things.",
  /** In the ? panel, under the replay button. */
  help: "They run on a small made up board, so yours stays as it is.",
} as const;

/** One first-open hint: a line on the pane it is about, dismissed once. */
export interface Hint {
  id: string;
  pane: PaneId;
  text: string;
}

/**
 * The first-open hints, one per pane at most, in the order they are offered.
 * The ids are the storage keys (`mind-hint-<id>` on a live account).
 */
export const HINTS: readonly Hint[] = [
  { id: "mind", pane: "mind", text: "New things wait in the tray until you give them a place." },
  { id: "calendar", pane: "calendar", text: "Tap a concern on the Mind to see only its blocks here." },
  { id: "today", pane: "today", text: "The line at the top says what is now, what is next and what waits on you." },
  { id: "forecast", pane: "forecast", text: "Old numbers say how old they are." },
  { id: "lanes", pane: "lanes", text: "Tasks and their groups still live on the old Tasks page." },
  { id: "status", pane: "status", text: "How fresh each source is, and how each lane is doing." },
  { id: "past-due", pane: "past-due", text: "Tasks whose date went by. Change the date on the old Tasks page." },
  { id: "not-today", pane: "not-today", text: "What today had no room for, with the reason." },
  { id: "steps", pane: "steps", text: "The open steps of your lanes. Pick a lane to see only its own." },
  { id: "side-quests", pane: "side-quests", text: "Tasks that belong to no lane." },
  { id: "done", pane: "done", text: "What you finished lately, newest first." },
  { id: "accounts", pane: "accounts", text: "What each account holds, as far as the records go." },
  { id: "coming-up", pane: "coming-up", text: "Bills and pay that have a date, soonest first." },
  { id: "hours", pane: "hours", text: "This week's hours against your targets and caps." },
  { id: "ledger", pane: "ledger", text: "Money in and out, newest first." },
];

export const HINT_COPY = {
  dismiss: "Got it",
  /** The hint's own region name: "Hint for Calendar". */
  label: "Hint for {pane}",
  /** The first data-changing drop, kept word for word from the old tour. */
  firstChange: "I propose, you confirm.",
  /** The first cross-pane drag. */
  firstDrag: "The label says what letting go will do.",
} as const;

/**
 * What an empty region of the Mind says (section 6, layer 4), chosen by
 * empty.ts. The other panes keep their empty lines with their own words
 * (view/desk.ts, view/quests.ts, view/money.ts).
 */
export const EMPTY_COPY = {
  /** A region that gathers a folder of the vault with nothing in it. */
  folder: "This fills from the {folder} folder in your notes. Nothing is there yet: add a note to it and it turns up on this board.",
  /** The same region when the notes have not been read. */
  unread: "This fills from the {folder} folder in your notes, which have not been read yet.",
  /** A region with nothing filed in it. Move to... is the way that works everywhere. */
  region: "Nothing here yet. Drag a card here, or pick Move to... in a card's \u22EF menu. It stays where you put it.",
} as const;

export const HELP_COPY = {
  button: "?",
  buttonName: "Help and the three moves",
  title: "Help",
  replay: "Show me the three moves",
  /** Only on the sample (section 6, layer 1). */
  sampleHead: "Practice on the sample",
  sampleLine: "Move anything here: it is invented, and Reset sample puts it all back.",
  reset: "Reset sample",
  resetAsk: "Put every card on the sample back where it started?",
  resetYes: "Reset",
  resetNo: "Keep it",
  hintsHead: "Hints",
  hintsList: "What each pane is for",
  hintsAgain: "Show the hints again",
  keysHead: "Keys",
  keys: [
    ["Space", "Pick up a card, then drop it"],
    ["Arrows", "Move the card you picked up"],
    ["Esc", "Put it back, or clear the focus"],
    ["m", "Move to..."],
    ["p", "Pile onto the next card"],
    ["z", "Undo on the board"],
  ] as ReadonlyArray<readonly [string, string]>,
  newHead: "What's new",
  news: [
    "The Mind: your projects, people and loose thoughts, where you put them.",
    "A line at the top says what is now, what is next and how fresh things are.",
    "Every move has an Undo that never times out.",
    "Drag a region by its name to move it, or by its corner to change its width. With a finger, hold the name first.",
    "With a finger, swipe a card to the left to mute it.",
  ] as readonly string[],
  close: "Close",
  elsewhereHead: "Elsewhere",
} as const;

/** The old pages, reached from the rail until they become panes (section 7). */
export { ELSEWHERE } from "@/app/lib/v2/view/old-pages";

export const HEADS_UP_COPY = {
  /** The line's own name, read and not seen. */
  label: "Heads-up",
  next: "Next:",
  /** "studio call at 15:00, 40 min" */
  nextAt: "{title} at {time}",
  nextLong: "{title} at {time}, {length}",
  now: "Now:",
  nothingNext: "Nothing else planned today.",
  waitOne: "1 thing waits on you.",
  waitMany: "{n} things wait on you.",
  approveOne: "1 to approve.",
  approveMany: "{n} to approve.",
  vaultRead: "Vault read {time}.",
  vaultNever: "Vault not read yet.",
  calendarRead: "Calendar read {time}.",
  calendarLate: "Calendar not seen since {time}.",
  calendarNever: "Calendar not read yet.",
} as const;

/** Fills `{slot}` in a template. A slot with no value stays as written. */
export function fill(template: string, slots: Readonly<Record<string, string | number>>): string {
  return template.replace(/\{(\w+)\}/g, (whole, key: string) =>
    Object.prototype.hasOwnProperty.call(slots, key) ? String(slots[key]) : whole,
  );
}
