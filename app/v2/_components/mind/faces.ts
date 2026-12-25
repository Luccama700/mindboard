// What a card says: its title, the lines under it, and its state. Worked out
// from the board and the source's data every time a card is drawn, never saved
// (types.ts, "card states").
//
// HONEST ABOUT WHAT STAGE 1 CANNOT KNOW. "changed" needs the title or date the
// card had when it was placed, and "done" needs a task's status; neither is on
// the board or in MindScreenData yet, so no card here is ever drawn as changed
// or done. A pinned task, event, lane, money line or note has no data in the
// Mind's slice of the desk at all, so it is drawn "unread" with what its
// reference says, never with an invented title.

import type { CardRef, CardState, MindScreenData, MindSet } from "@/app/lib/v2/mind/types";

import { linkOf } from "./engine";

export interface CardFace {
  title: string;
  /** Lines under the title, in order. Plain text. */
  lines: string[];
  state: CardState;
  /** A group's colour, for the dot before the title, or null. */
  color: string | null;
  /** How the concern's group link was made, when it has one. */
  linkedBy: "confirmed" | "name" | null;
  /** The groups whose calendar blocks this card lights when it is in focus. */
  groups: string[];
  /** True for a concern with no group linked: the menu offers "Link a group". */
  unlinked: boolean;
}

/** Every string a card face prints. */
export const FACE_COPY = {
  noTasks: "No tasks linked",
  linkedByName: "linked by name",
  deleted: "This was deleted",
  moved: "Not at this path. Moved?",
  notRead: "Not read on this board yet",
  noOpen: "Nothing open",
  idea: "Idea",
  groupUnread: "Not read just now",
} as const;

/**
 * A note that says only which DAY it was touched arrives as that day's start,
 * midnight on its own clock. It is then told in days, never in hours.
 */
function dayOnly(at: string): boolean {
  return /T00:00:00(?:\.0+)?(?:[+-]\d{2}:\d{2}|Z)$/.test(at);
}

/** Whole days since a day-only touch. */
function daysSince(ms: number): number {
  return Math.max(0, Math.floor(ms / 86_400_000));
}

/** "touched 2d ago", from two instants. Null when either is missing. */
export function touchedLabel(at: string | null, now: string): string | null {
  if (at === null) return null;
  const ms = Date.parse(now) - Date.parse(at);
  if (!Number.isFinite(ms)) return null;
  if (dayOnly(at)) return daysSince(ms) === 0 ? "touched today" : `touched ${daysSince(ms)}d ago`;
  const minutes = Math.max(0, Math.floor(ms / 60_000));
  if (minutes < 60) return minutes < 2 ? "touched just now" : `touched ${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `touched ${hours}h ago`;
  return `touched ${Math.floor(hours / 24)}d ago`;
}

/**
 * How lit a card is, from the days since its note was touched (the look
 * verdict's light levels): 3 lit (today), 2 warm (1 to 3 days), 1 cooling (4
 * to 8), 0 left alone (9 or more). Null when either instant is missing, and
 * then the card is drawn plain. Whole days on the clock, so a note touched
 * late last night is "warm" in the morning, not "lit".
 */
export type LightLevel = 0 | 1 | 2 | 3;

export function lightLevel(at: string | null, now: string): LightLevel | null {
  if (at === null) return null;
  const then = Date.parse(at);
  const end = Date.parse(now);
  if (!Number.isFinite(then) || !Number.isFinite(end)) return null;
  const day = (ms: number) => Math.floor(ms / 86_400_000);
  const days = dayOnly(at) ? daysSince(end - then) : Math.max(0, day(end) - day(then));
  if (days === 0) return 3;
  if (days <= 3) return 2;
  if (days <= 8) return 1;
  return 0;
}

/** "09:12" from an instant, as the clock on that instant reads it. */
export function clockOf(at: string): string {
  const match = /T(\d{2}:\d{2})/.exec(at);
  return match ? match[1] : at;
}

/** The last part of a vault path, without ".md". */
export function nameOfPath(path: string): string {
  const last = path.split("/").pop() ?? path;
  return last.replace(/\.md$/i, "");
}

export function faceOf(
  ref: CardRef,
  set: MindSet,
  data: MindScreenData,
  now: string,
): CardFace {
  const base = { color: null, linkedBy: null, groups: [], unlinked: false } as const;
  const unread = data.vaultReadAt === null;
  switch (ref.kind) {
    case "concern": {
      const concern = data.concerns.find((c) => c.path === ref.path);
      if (concern === undefined) {
        return {
          ...base,
          title: nameOfPath(ref.path),
          lines: [unread ? FACE_COPY.notRead : FACE_COPY.moved],
          state: unread ? "unread" : "missing",
          groups: [],
        };
      }
      const link = linkOf(set, data, concern.path);
      const group = link === null ? undefined : data.groups.find((g) => g.id === link.group);
      // A link to a group that could not be read is still a link.
      const blind = link !== null && group === undefined && data.groupsUnread === true;
      const lines: string[] = [];
      if (concern.nextStep !== null) lines.push(concern.nextStep.text);
      else if (group?.nextTask) lines.push(group.nextTask);
      else if (blind) lines.push(FACE_COPY.groupUnread);
      else if (group === undefined) lines.push(FACE_COPY.noTasks);
      else lines.push(FACE_COPY.noOpen);
      const touched = touchedLabel(concern.touchedAt, now);
      if (touched !== null) lines.push(touched);
      return {
        title: concern.title,
        lines,
        state: unread ? "unread" : "live",
        color: group?.color ?? null,
        linkedBy: group === undefined ? null : (link?.by ?? null),
        groups: group === undefined ? [] : [group.id],
        unlinked: group === undefined && !blind,
      };
    }
    case "group": {
      const group = data.groups.find((g) => g.id === ref.id);
      if (group === undefined && data.groupsUnread === true) {
        return { ...base, title: "Group", lines: [FACE_COPY.groupUnread], state: "unread", groups: [] };
      }
      if (group === undefined) {
        return { ...base, title: "Group", lines: [FACE_COPY.deleted], state: "missing", groups: [] };
      }
      const lines = [group.openCount === 0 ? FACE_COPY.noOpen : `${group.openCount} open`];
      if (group.nextTask !== null) lines.push(group.nextTask);
      return { ...base, title: group.name, lines, state: "live", color: group.color, groups: [group.id] };
    }
    case "idea": {
      if (ref.path !== null && !unread && !data.ideas.some((i) => i.path === ref.path)) {
        return { ...base, title: ref.text, lines: [FACE_COPY.moved], state: "missing", groups: [] };
      }
      return { ...base, title: ref.text, lines: [FACE_COPY.idea], state: "live", groups: [] };
    }
    case "note":
      return { ...base, title: nameOfPath(ref.path), lines: [FACE_COPY.notRead], state: "unread", groups: [] };
    case "lane":
      return { ...base, title: ref.key, lines: [FACE_COPY.notRead], state: "unread", groups: [] };
    default:
      return {
        ...base,
        title: ref.kind[0].toUpperCase() + ref.kind.slice(1),
        lines: [FACE_COPY.notRead],
        state: "unread",
        groups: [],
      };
  }
}
