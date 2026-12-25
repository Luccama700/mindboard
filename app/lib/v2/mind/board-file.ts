// A board as a file, so it can be carried to another device: the board is kept
// in one browser and nowhere else.
//
// The file says which account it is from (the same opaque name its storage key
// uses). Another account's board would only point at things this one does not
// have, so it is refused, as is a board from a newer build. Pure.

import { readMind, serializeMindSet } from "./parse";
import type { MindSet } from "./types";

const KIND = "mindboard-mind";

/** The largest file worth reading: a full board is well under a tenth of it. */
export const MAX_BOARD_FILE = 5_000_000;

export function boardFile(set: MindSet, account: string | undefined, savedAt: string): string {
  return JSON.stringify(
    { kind: KIND, account: account ?? null, savedAt, board: JSON.parse(serializeMindSet(set)) as unknown },
    null,
    1,
  );
}

export type BoardFileRead =
  | { ok: true; set: MindSet }
  | { ok: false; why: "not-a-board" | "newer" | "other-account" };

export function readBoardFile(text: string, account: string | undefined): BoardFileRead {
  let file: unknown;
  try {
    file = JSON.parse(text);
  } catch {
    return { ok: false, why: "not-a-board" };
  }
  if (file === null || typeof file !== "object" || (file as { kind?: unknown }).kind !== KIND) {
    return { ok: false, why: "not-a-board" };
  }
  const from = (file as { account?: unknown }).account;
  if (typeof from === "string" && from !== account) return { ok: false, why: "other-account" };
  const read = readMind(JSON.stringify((file as { board?: unknown }).board ?? null));
  if (read.kind === "board") return { ok: true, set: read.set };
  return { ok: false, why: read.kind === "foreign" ? "newer" : "not-a-board" };
}
