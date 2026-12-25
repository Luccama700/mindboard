// The quests of a local snapshot folder: the day the same request already
// loaded, plus the history of what was finished, read from the folder's task
// file.
//
// Server only: reads files. Never imported by anything a browser loads.
//
// THE SAME RULES AS THE DAY, and as the live source: what is made of the rows is
// in ../compose/quests.ts.
//
// A COPY STOPS KNOWING ON THE DAY IT WAS TAKEN. Its history is the 28 days up to
// that day (never later than the planned day), and `historyThrough` says which
// day that is, so the panes can say where "lately" ends instead of counting the
// days since the copy as days in which nothing was finished.

import { z } from "zod";

import { composeQuests } from "@/app/lib/v2/compose/quests";
import { compareText } from "@/app/lib/v2/plan/day";
import type { QuestsScreenData } from "@/app/lib/v2/view/desk-data";
import { doneDayOf } from "@/app/lib/v2/view/quests";
import type { TodayScreenData } from "@/app/lib/v2/view/screen-data";

import {
  SNAPSHOT_FILES,
  readGroupRows,
  readOptionalRows,
  readRules,
  readSnapshotMeta,
} from "./files";

/**
 * The columns this reader needs, and nothing stricter than the day's own read.
 *
 * Every row of the account passes through this, the open ones too, so anything
 * the day's reader accepts this one accepts: a null title or group is a row the
 * export really holds. The finish time is checked by hand rather than here,
 * because a finish time nobody can read skips its row instead of failing the
 * file.
 */
const doneRowSchema = z.object({
  id: z.string().min(1),
  title: z
    .string()
    .nullish()
    .transform((value) => value ?? null),
  group_id: z
    .string()
    .nullish()
    .transform((value) => value ?? null),
  status: z.unknown(),
  completed_at: z.unknown(),
});

/**
 * Built on the day the same request already loaded, so Quests is handed the
 * very planner input Today plans from. What it adds is read from the folder:
 * the history of what was finished.
 *
 * - `historyThrough` is the planning day the copy was taken on (`doneDayOf` of
 *   the snapshot's own `takenAt`), or the planned day when that is earlier; null
 *   when the file holds no finished row with a readable time at all.
 * - `done` is the finished rows whose finish falls on that day or one of the 27
 *   before it, by the same day rule, newest first. A finish after it is not the
 *   copy's to speak for as of the planned day.
 * - `historyDays` is 28 whenever there is a history: the export holds every task
 *   the account has, so it reaches back further than any span.
 *
 * Null only when the folder has no task file. A file that is there and cannot
 * be read throws the `LocalSnapshotError` every file of the folder throws: a
 * literal file name and a fixed phrase, never a path or a value.
 */
export async function loadLocalQuests(
  dir: string,
  today: TodayScreenData,
): Promise<QuestsScreenData | null> {
  const meta = await readSnapshotMeta(dir);
  const rows = await readOptionalRows(dir, SNAPSHOT_FILES.tasks, meta.userId, doneRowSchema);
  if (rows === null) return null;

  const { document } = await readRules(dir, meta.timeZone);
  const { input } = today;
  const takenDay = doneDayOf(meta.takenAt, input.rules);
  return composeQuests({
    today,
    rows,
    lanes: document.lanes,
    groups: await readGroupRows(dir, meta.userId),
    through: takenDay !== null && compareText(takenDay, input.date) < 0 ? takenDay : input.date,
    complete: false,
  });
}
