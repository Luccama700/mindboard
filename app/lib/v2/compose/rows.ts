// Two small rules every source of the desk reads its rows by: which text is a
// day, and what a group's tag is. A leaf, so the folder's readers, the live
// reader and the composition can all use it.

import { zonedDateKey } from "@/app/lib/snapshots/zoned-time";
import type { TaskTag } from "@/app/lib/v2/view/screen-data";

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

/** What a group has to carry for its tasks' tags. */
export interface TaggedGroup {
  id: string;
  name: string | null;
  color: string | null;
}

/**
 * A date key that names a day that exists.
 *
 * The shape is not enough. "2026-13-45" matches it and every piece of date
 * arithmetic downstream would quietly carry it forward as 2027-02-14, so the
 * day has to survive the round trip. Exported because the `date` parameter is
 * judged by the same rule.
 */
export function isRealDateKey(value: string): boolean {
  if (!DATE_ONLY.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  return zonedDateKey(Date.UTC(year, month - 1, day), "UTC") === value;
}

/** What a task's row says about whose it is, and where its copy on a calendar is. */
export interface OwnedRow {
  id: string;
  group_id: string | null;
  gcal_event_id?: string | null;
  gcal_calendar_id?: string | null;
}

/**
 * Task id to group id, and the id of the event a task was pushed to (as the
 * calendar reader spells it, `calendar:event`) to the same group. A task in no
 * group is left out.
 */
export function groupIdsOf(rows: readonly OwnedRow[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const row of rows) {
    if (row.group_id === null) continue;
    out[row.id] = row.group_id;
    if (row.gcal_event_id && row.gcal_calendar_id) out[`${row.gcal_calendar_id}:${row.gcal_event_id}`] = row.group_id;
  }
  return out;
}

/**
 * A group's tag: its name and the colour the user chose for it. None for a
 * group with no name or no colour, because the screen derives a readable text
 * colour from the tag and cannot do that with an empty string.
 *
 * The one rule for it: the day's tags (`tagsFor` in ./day.ts) and the
 * history's (./quests.ts) both read a group through this.
 */
export function groupTag(group: TaggedGroup): TaskTag | null {
  const { name, color } = group;
  if (name === null || name.length === 0 || color === null || color.length === 0) return null;
  return { label: name, color };
}
