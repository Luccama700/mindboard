// What the Mind tells the calendar, by data only (plan 4.2): which calendars
// a focused concern lights, which it dims, and which calendars room view must
// not name.
//
// A BLOCK REACHES A CONCERN ONLY THROUGH A CALENDAR ID: a concern's linked
// group (confirmed, or suggested by name, as the card itself shows it), and
// that group's `calendarId`. Never by title. An event whose calendar no group
// carries is unmapped, and stays neutral under a focus.
//
// A PLANNED BLOCK REACHES ONE THROUGH ITS TASK: by the group's id when the
// source says whose the task is (screen-data.ts `groupIds`), else the group
// whose next task it is, or the group its tag names. A tag carries the group's own name and
// no id (screen-data.ts), so two groups of one name cannot be told apart: a
// focus then leaves the block neutral, and room view hides it if either is
// private.
//
// ROOM VIEW HIDES MORE RATHER THAN LESS. A group is private when its card sits
// in a private region, or the card of a concern linked to it does, or that
// concern is on no region yet and its role is one a private region gathers
// (People always is, as in the tray). A calendar is private when any private
// group carries it. One calendar can serve a private and an open group; it is
// then private, because a title cannot be shown for one and hidden for the
// other.
//
// Pure. The pane works these out from the board it has and the source's data.

import type { MindScreenData, MindSet } from "@/app/lib/v2/mind/types";
import type { TaskTag } from "@/app/lib/v2/view/screen-data";

import { linkOf } from "./engine";

/** The groups' calendars, by group id. A group with no calendar is left out. */
function calendarsByGroup(data: MindScreenData): Map<string, string> {
  const out = new Map<string, string>();
  for (const group of data.groups) if (group.calendarId !== null) out.set(group.id, group.calendarId);
  return out;
}

/**
 * The calendars a focus on these groups lights, and every other calendar a
 * group carries, which it dims. A calendar in both is lit.
 */
export function focusCalendars(
  groups: readonly string[],
  data: MindScreenData,
): { lit: string[]; dim: string[] } {
  const byGroup = calendarsByGroup(data);
  const lit = new Set<string>();
  for (const group of groups) {
    const calendar = byGroup.get(group);
    if (calendar !== undefined) lit.add(calendar);
  }
  const dim = new Set<string>();
  for (const calendar of byGroup.values()) if (!lit.has(calendar)) dim.add(calendar);
  return { lit: [...lit].sort(), dim: [...dim].sort() };
}

/** Task id to its group's name and colour, as the day carries them. */
export type TaskTags = Readonly<Record<string, TaskTag>>;

/** A group's name as a tag, a lane and the Mind each carry it: some trim it and some do not. */
export const groupName = (name: string): string => name.trim();

/** Task id to its group's id, as the day carries them. */
export type GroupIds = Readonly<Record<string, string>>;
const NO_IDS: GroupIds = {};

/**
 * Every group a task may belong to: the one the source says by id, else by the
 * group's next task, else by the name on its tag.
 */
export function groupsOfTask(taskId: string, data: MindScreenData, tags: TaskTags, ids: GroupIds = NO_IDS): string[] {
  if (Object.hasOwn(ids, taskId)) return [ids[taskId]];
  const byId = data.groups.filter((group) => group.nextTaskId === taskId).map((group) => group.id);
  if (byId.length > 0) return byId;
  if (!Object.hasOwn(tags, taskId)) return [];
  const label = groupName(tags[taskId].label);
  return data.groups.filter((group) => groupName(group.name) === label).map((group) => group.id);
}

/**
 * The tasks a focus on these groups lights, and every other group's, which it
 * dims. A task no single group can be named for is in neither.
 */
export function focusTasks(
  groups: readonly string[],
  data: MindScreenData,
  tags: TaskTags,
  groupIds: GroupIds = NO_IDS,
): { lit: string[]; dim: string[] } {
  const ids = new Set([...Object.keys(tags), ...Object.keys(groupIds)]);
  for (const group of data.groups) if (group.nextTaskId) ids.add(group.nextTaskId);
  const lit: string[] = [];
  const dim: string[] = [];
  for (const id of [...ids].sort()) {
    const of = groupsOfTask(id, data, tags, groupIds);
    if (of.length !== 1) continue;
    (groups.includes(of[0]) ? lit : dim).push(id);
  }
  return { lit, dim };
}

/** The groups room view must not name, nor anything of theirs. */
export function privateGroups(set: MindSet, data: MindScreenData): Set<string> {
  const privateRegions = new Set(set.regions.filter((region) => region.private).map((region) => region.id));
  const privateRoles = new Set(set.regions.flatMap((region) => (region.private && region.role ? [region.role] : [])));
  const out = new Set<string>();
  const placed = new Set<string>();
  for (const card of set.cards) {
    if (card.ref.kind === "concern") placed.add(card.ref.path);
    if (!privateRegions.has(card.region)) continue;
    if (card.ref.kind === "group") out.add(card.ref.id);
    else if (card.ref.kind === "concern") {
      const group = linkOf(set, data, card.ref.path)?.group;
      if (group) out.add(group);
    }
  }
  for (const concern of data.concerns) {
    if (placed.has(concern.path)) continue;
    if (concern.role !== "people" && !privateRoles.has(concern.role)) continue;
    const group = linkOf(set, data, concern.path)?.group;
    if (group) out.add(group);
  }
  return out;
}

/** The calendars room view must not name, in id order. */
export function privateCalendars(set: MindSet, data: MindScreenData): string[] {
  const hidden = privateGroups(set, data);
  const out = new Set<string>();
  for (const [group, calendar] of calendarsByGroup(data)) if (hidden.has(group)) out.add(calendar);
  return [...out].sort();
}
