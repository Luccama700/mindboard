// The quests that go with a composed day: the day itself, plus the history of
// what was finished, from rows somebody else read. Pure, like ./day.ts, and
// moved out of the snapshot loader (../local/quests.ts) for the same reason.
//
// THE SAME RULES AS THE DAY. A finished task's lane and title come from the two
// rules an open one's do (`laneOfGroup` and `titleOf`, engine/task-rules.ts),
// and its tag from the one group rule the day's tags use (`groupTag`, ./rows.ts).

import { zonedIso } from "@/app/lib/snapshots/zoned-time";
import { laneOfGroup, titleOf } from "@/app/lib/v2/engine/task-rules";
import { compareText } from "@/app/lib/v2/plan/day";
import type { RulesDocument } from "@/app/lib/v2/store/types";
import type { DateKey } from "@/app/lib/v2/types";
import type { QuestDone, QuestsScreenData } from "@/app/lib/v2/view/desk-data";
import { QUEST_HISTORY_DAYS, doneDayOf, withinDays } from "@/app/lib/v2/view/quests";
import type { TaskTag, TodayScreenData } from "@/app/lib/v2/view/screen-data";

import { groupTag, type TaggedGroup } from "./rows";

/** The one status that means finished. */
const DONE = "done";

/**
 * A finish time this reader trusts: a date, `T` or a space, a time, and a FULL
 * offset (`Z`, or a sign with hours and minutes, with or without the colon).
 *
 * The offset is required, not assumed: without one `Date.parse` reads the time
 * in the zone of whatever process runs it. Postgres writes every `timestamptz`
 * with one, in either separator. A short "+00", a bare day or any other spelling
 * is skipped like a time nobody can read, and every accepted spelling is
 * rewritten into the one format the language defines (`normalFinish`) before it
 * is parsed, so no engine is left to guess.
 */
const FINISH_TIME =
  /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})(?::(\d{2})(?:\.(\d+))?)?(Z|[+-]\d{2}:?\d{2})$/;

/** An accepted finish time in the ECMAScript date time format, or null. */
function normalFinish(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const match = FINISH_TIME.exec(value.trim());
  if (match === null) return null;
  const [, date, clock, seconds, fraction, offset] = match;
  const millis = fraction === undefined ? "" : `.${fraction.slice(0, 3).padEnd(3, "0")}`;
  const zone = offset === "Z" ? "Z" : `${offset.slice(0, 3)}:${offset.slice(-2)}`;
  return `${date}T${clock}:${seconds ?? "00"}${millis}${zone}`;
}

/** Epoch milliseconds of a finish time, or null for one this reader does not trust. */
function finishMs(value: unknown): number | null {
  const text = normalFinish(value);
  if (text === null) return null;
  const ms = Date.parse(text);
  return Number.isFinite(ms) ? ms : null;
}

/** A task's row as the history reads it. Any status: only finished ones count. */
export interface DoneRow {
  id: string;
  title: string | null;
  group_id: string | null;
  status?: unknown;
  completed_at?: unknown;
  gcal_event_id?: string | null;
  gcal_calendar_id?: string | null;
}

export interface QuestParts {
  /** The day the same request composed: Quests is handed its very planner input. */
  today: Pick<TodayScreenData, "input" | "placed" | "lanes" | "tags">;
  rows: readonly DoneRow[];
  lanes: RulesDocument["lanes"];
  groups: readonly TaggedGroup[];
  /** The last day the rows can speak for. */
  through: DateKey;
  /**
   * True when the rows are the whole history of the span even if there are none
   * (the live source asked for exactly that). False for a copy, where no
   * finished row at all means it keeps no history.
   */
  complete: boolean;
}

/**
 * The finished rows whose finish falls on `through` or one of the 27 days before
 * it, newest first, beside the day's own input. A finish time nobody can read
 * skips its row.
 */
export function composeQuests(parts: QuestParts): QuestsScreenData {
  const { today, rows, lanes, groups, through, complete } = parts;
  const { input } = today;
  const rules = input.rules;
  const tags = new Map<string, TaskTag>();
  for (const group of groups) {
    const tag = groupTag(group);
    if (tag !== null) tags.set(group.id, tag);
  }

  let finishes = 0;
  const done: QuestDone[] = [];
  for (const row of rows) {
    if (row.status !== DONE) continue;
    const ms = finishMs(row.completed_at);
    if (ms === null) continue;
    finishes += 1;

    // One spelling, in the user's zone, so the panes read it as the day reads
    // every other instant.
    const doneAt = zonedIso(ms, rules.timeZone);
    // Planning day, by `doneDayOf`, as the panes read it.
    const day = doneDayOf(doneAt, rules);
    if (day === null || !withinDays(day, through, QUEST_HISTORY_DAYS)) continue;

    const tag = row.group_id === null ? undefined : tags.get(row.group_id);
    done.push({
      id: row.id,
      title: titleOf(row.title),
      lane: laneOfGroup(row.group_id, lanes)?.key ?? null,
      tag: tag === undefined ? null : { ...tag },
      doneAt,
    });
  }

  done.sort(
    (a, b) => Date.parse(b.doneAt) - Date.parse(a.doneAt) || compareText(a.id, b.id),
  );

  const known = complete || finishes > 0;
  return {
    input,
    placed: today.placed,
    lanes: today.lanes,
    tags: today.tags,
    done,
    historyThrough: known ? through : null,
    historyDays: known ? QUEST_HISTORY_DAYS : 0,
  };
}
