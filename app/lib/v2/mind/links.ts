// Which task group a concern is linked to.
//
// A concern links to at most one group, and the link is stored on the board
// (`MindSet.links`, concern path to a value) so it is not guessed afresh on
// every render. The value says which of three states the link is in:
//
//   "g-film"   confirmed: the person linked it, or confirmed a suggestion.
//              Never re-matched, whatever the names do later.
//   "?g-film"  suggested: on first sight the names matched, and the card says
//              "linked by name" until the person confirms, changes or clears it.
//   ""         cleared: the person said no. Nothing is suggested again.
//
// No entry at all means the concern has not been seen yet, and `suggestLinks`
// may look for a match. A group id that is empty or begins with "?" cannot be
// told apart from those states, so it is never linked (`linkableGroup`).
//
// Matching is by name only: lowercase, accents and punctuation stripped, runs
// of space folded, as the mindspace seed merges notes and groups. A match is
// suggested only when it is unambiguous: one group with that name, one concern
// with that name, and the group not already linked to another concern.
//
// Pure: no clock, no storage. Ops return the SAME set when nothing changes.

import type { MindConcern, MindGroup, MindScreenData, MindSet } from "./types";

/** The longest group id a link can hold (parse.ts MAX_ID). */
const MAX_GROUP = 512;

const SUGGESTED = "?";

export type LinkState =
  | { state: "none" }
  | { state: "cleared" }
  | { state: "suggested"; group: string }
  | { state: "confirmed"; group: string };

/** A name as the matcher compares it. */
export function normalizeName(name: string): string {
  return name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/** Whether a group id can be stored as a link at all. */
export function linkableGroup(id: string): boolean {
  return id.length > 0 && id.length <= MAX_GROUP && !id.startsWith(SUGGESTED);
}

export function linkOf(set: MindSet, path: string): LinkState {
  if (!Object.prototype.hasOwnProperty.call(set.links, path)) return { state: "none" };
  const value = set.links[path];
  if (value === "") return { state: "cleared" };
  if (value.startsWith(SUGGESTED)) return { state: "suggested", group: value.slice(1) };
  return { state: "confirmed", group: value };
}

/** The group a concern shows, suggested or confirmed, or null. */
export function groupOf(set: MindSet, path: string): string | null {
  const link = linkOf(set, path);
  return link.state === "suggested" || link.state === "confirmed" ? link.group : null;
}

/**
 * Every group some concern shows, so it is merged into that card and not shown
 * alone. A muted concern shows nothing, so its group is shown as its own card
 * while it is muted. The pane hides a group card whose group is in this set, so
 * when the concern is unmuted the group shows once again, on the concern.
 */
export function linkedGroups(set: MindSet): Set<string> {
  const out = new Set<string>();
  const muted = new Set(set.muted);
  for (const path of Object.keys(set.links)) {
    if (muted.has(path)) continue;
    const group = groupOf(set, path);
    if (group !== null) out.add(group);
  }
  return out;
}

/** The concern a group is linked to, or null. */
export function concernOf(set: MindSet, group: string): string | null {
  for (const path of Object.keys(set.links).sort()) {
    if (groupOf(set, path) === group) return path;
  }
  return null;
}

function withLink(set: MindSet, path: string, value: string): MindSet {
  if (Object.prototype.hasOwnProperty.call(set.links, path) && set.links[path] === value) return set;
  return { ...set, links: { ...set.links, [path]: value } };
}

/**
 * Link a concern to a group, confirmed. A group links to one concern, so
 * whichever concern showed it before is cleared.
 */
export function linkTo(set: MindSet, path: string, group: string): MindSet {
  if (path.length === 0 || !linkableGroup(group)) return set;
  let links: Record<string, string> | null = null;
  for (const other of Object.keys(set.links)) {
    if (other !== path && groupOf(set, other) === group) {
      links ??= { ...set.links };
      links[other] = "";
    }
  }
  const base = links === null ? set : { ...set, links };
  return withLink(base, path, group);
}

/** Make a suggested link confirmed. Anything else is left as it is. */
export function confirmLink(set: MindSet, path: string): MindSet {
  const link = linkOf(set, path);
  return link.state === "suggested" ? withLink(set, path, link.group) : set;
}

/** The person said no: no link, and nothing suggested again. */
export function clearLink(set: MindSet, path: string): MindSet {
  return path.length === 0 ? set : withLink(set, path, "");
}

/**
 * The matches for concerns not seen before, stored as suggestions. Concerns
 * that already have an entry (any state) are left alone, so this is idempotent
 * and a confirmed or cleared link is never re-matched.
 */
export function suggestLinks(
  set: MindSet,
  concerns: readonly MindConcern[],
  groups: readonly MindGroup[],
): MindSet {
  const groupsByName = new Map<string, MindGroup[]>();
  for (const group of groups) {
    if (!linkableGroup(group.id)) continue;
    const key = normalizeName(group.name);
    if (key === "") continue;
    groupsByName.set(key, [...(groupsByName.get(key) ?? []), group]);
  }
  const concernsByName = new Map<string, number>();
  for (const concern of concerns) {
    const key = normalizeName(concern.title);
    concernsByName.set(key, (concernsByName.get(key) ?? 0) + 1);
  }
  // Every group some concern holds, muted ones included: a muted concern's
  // group is shown on its own, but it is still that concern's, so it is never
  // suggested to another concern (which would show it twice on unmute).
  const taken = new Set<string>();
  for (const path of Object.keys(set.links)) {
    const group = groupOf(set, path);
    if (group !== null) taken.add(group);
  }
  let links: Record<string, string> | null = null;
  for (const concern of concerns) {
    if (Object.prototype.hasOwnProperty.call(set.links, concern.path)) continue;
    if (links !== null && Object.prototype.hasOwnProperty.call(links, concern.path)) continue;
    const key = normalizeName(concern.title);
    const matches = groupsByName.get(key);
    if (matches === undefined || matches.length !== 1 || concernsByName.get(key) !== 1) continue;
    const group = matches[0].id;
    if (taken.has(group)) continue;
    taken.add(group);
    links ??= { ...set.links };
    links[concern.path] = SUGGESTED + group;
  }
  return links === null ? set : { ...set, links };
}

/** The same, from the desk's data. */
export function suggestFromData(set: MindSet, data: MindScreenData): MindSet {
  return suggestLinks(set, data.concerns, data.groups);
}
