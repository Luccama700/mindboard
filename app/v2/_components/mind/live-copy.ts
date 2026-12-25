// The words of the Mind's live parts: the notes it could not read, the reader,
// thoughts written down, and the board as a file. Plain words, no dashes.

import type { BoardFileRead } from "@/app/lib/v2/mind/board-file";
import type { OpenedNote, PutDownResult } from "@/app/lib/v2/mind/note";

type Why<T> = Extract<T, { ok: false }> extends { why: infer W } ? Extract<W, string> : never;

export const LIVE_COPY = {
  notConnected: "Your notes are not connected, so only your task groups are here.",
  connect: "Connect them in Brain",
  vaultUnread: "Your notes could not be read just now. Their cards show the last name known here.",
  groupsUnread: "Your task groups could not be read just now.",
  openNote: "Open the note",
  openTasks: "Open its tasks",
  // the reader
  loading: "Opening the note.",
  close: "Close",
  back: "Back",
  inBrain: "Open in Brain",
  noReader: "The reader did not load. Reload the page, or open the note in Brain.",
  readOnly: "Read only here.",
  cut: "The note goes on. Brain shows all of it.",
  empty: "This note is empty.",
  again: "Try again",
  picture: "picture",
  // thoughts
  saving: "Saving to your notes.",
  saved: "Saved to your notes, in the Inbox.",
  saveNow: "Save to your notes",
  // the tray
  findInTray: "Find in the tray",
  noneFound: "Nothing in the tray by that name.",
  showFewer: "Show fewer",
  // the file
  file: "This board on another device",
  fileHint:
    "The board is kept in this browser only. Save it as a file, then open that file on the other device. It holds your card names and thoughts, so keep it to yourself.",
  saveFile: "Save as a file",
  openFile: "Open a file",
  fileOpened: "The board from the file is here. Undo brings the last one back.",
  fileLocked: "This board was saved by a newer Mindboard, so a file cannot be opened over it.",
  fileTooBig: "That file is too big to be a board.",
} as const;

export const NOTE_WHY: Readonly<Record<Why<OpenedNote>, string>> = {
  "signed-out": "You are signed out. Sign in again to read your notes.",
  "not-connected": "Your notes are not connected.",
  missing: "There is no note by that name in your vault now. It may have been deleted or renamed.",
  failed: "The note could not be read just now.",
};

export const THOUGHT_WHY: Readonly<Record<Why<PutDownResult>, string>> = {
  "signed-out": "Not saved to your notes: you are signed out, or in with another account.",
  "not-connected": "Your notes are not connected.",
  refused: "Not saved to your notes: the key to your vault may read but not write.",
  failed: "Not saved to your notes just now.",
  late: "Your notes did not answer in time. Look in the Inbox before you save it again: it may be there.",
};

export const FILE_WHY: Readonly<Record<Why<BoardFileRead>, string>> = {
  "not-a-board": "That file is not a Mindboard board.",
  newer: "That file is from a newer Mindboard. Reload this page, then open it again.",
  "other-account": "That file is from another account, so its cards would point at nothing here.",
};

export function movedTo(path: string): string {
  return `This note is now at ${path.replace(/\.md$/i, "")}.`;
}

export function onlyHere(count: number): string {
  return count === 1
    ? "1 thought is kept in this browser only."
    : `${count} thoughts are kept in this browser only.`;
}

export function showAll(count: number): string {
  return `Show all ${count}`;
}
