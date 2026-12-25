// A card whose note is not at its path any more: find the note by its name,
// and point the card at where it is now.
//
// The card keeps its place, its pile, its size and its link: only what it
// points at changes. The note at the new path was usually offered in the tray
// as something new, and leaves it, since it is on the board now (parse.ts
// settle). Pure, like every op in store.ts.

import { normalizeName } from "./links";
import { MAX_PATH, cardIdFor, refKey, settle } from "./parse";
import type { MindChange } from "./store";
import type { CardRef, MindConcern, MindScreenData, MindSet } from "./types";

/** The name in a vault path: its last part, without ".md". */
function nameIn(path: string): string {
  return (path.split("/").pop() ?? path).replace(/\.md$/i, "");
}

/** How well a note answers to a name: 0 is the same name, null is not at all. */
function answers(concern: MindConcern, wanted: string, words: readonly string[]): number | null {
  const names = [normalizeName(concern.title), normalizeName(nameIn(concern.path))];
  if (names.includes(wanted)) return 0;
  if (names.some((name) => name.startsWith(wanted))) return 1;
  if (names.some((name) => words.every((word) => name.includes(word)))) return 2;
  // One word in common is a hint only when the word says something.
  return names.some((name) => words.some((word) => word.length > 3 && name.split(" ").includes(word))) ? 3 : null;
}

/**
 * The notes on the desk that answer to a name, best first. Notes that already
 * have a card are left out: a thing is on the board once. So are the ones
 * `hidden` names (room view), before the best few are taken.
 */
export function findNotes(
  set: MindSet,
  data: MindScreenData,
  name: string,
  limit = 8,
  hidden: (concern: MindConcern) => boolean = () => false,
): MindConcern[] {
  const wanted = normalizeName(name);
  if (wanted === "") return [];
  const words = wanted.split(" ").filter((word) => word !== "");
  const onBoard = new Set(set.cards.map((card) => refKey(card.ref)));
  return data.concerns
    .filter((concern) => concern.path.length <= MAX_PATH && !onBoard.has(refKey({ kind: "concern", path: concern.path })) && !hidden(concern))
    .map((concern) => ({ concern, rank: answers(concern, wanted, words) }))
    .filter((entry): entry is { concern: MindConcern; rank: number } => entry.rank !== null)
    .sort((a, b) => a.rank - b.rank || a.concern.title.localeCompare(b.concern.title, "en") || (a.concern.path < b.concern.path ? -1 : 1))
    .slice(0, limit)
    .map((entry) => entry.concern);
}

/** Point a concern's card at another note. Refused when that note has a card already. */
export function repointCard(set: MindSet, id: string, path: string): MindChange {
  const card = set.cards.find((other) => other.id === id);
  if (card === undefined || card.ref.kind !== "concern") return { set, event: null, refused: "unknown-card" };
  if (path === "" || path.length > MAX_PATH) return { set, event: null, refused: "empty" };
  const ref: CardRef = { kind: "concern", path };
  const key = refKey(ref);
  if (set.cards.some((other) => refKey(other.ref) === key)) return { set, event: null, refused: "same" };
  const old = card.ref.path;
  const nextId = card.id === refKey(card.ref) ? cardIdFor(ref) : card.id;

  const links = { ...set.links };
  const link = links[old];
  delete links[old];
  // A link the person made or cleared goes along; only a guess (or nothing) gives way to it.
  if (link !== undefined && (links[path] === undefined || links[path].startsWith("?"))) links[path] = link;

  const next = settle({
    ...set,
    cards: set.cards.map((other) => {
      if (other.id === id) return { ...other, id: nextId, ref, placedBy: "user" as const };
      return other.pile === id ? { ...other, pile: nextId } : other;
    }),
    links,
    muted: set.muted.filter((other) => other !== path),
  });
  return { set: next, event: { kind: "repoint", card: nextId, region: card.region } };
}
