// The rules the live day is planned by, for an account that wrote none.
//
// NO ROW IS NEEDED. `v2_rules` is empty for everybody today, and the desk must
// not write one. What stands in for it is what the person already told the old
// app: the time zone, when the day starts and ends, and their task groups, each
// of which becomes a lane. A row that does exist wins, except for the zone.
//
// THE ZONE IS THE DEVICE'S, FIRST (../view/zone.ts): it says where the person is.
// Then the old app's setting, the one place it is chosen by hand, and only then
// a stored rule's.
//
// A STORED TIME IS IN THE ACCOUNT'S ZONE, whatever this desk is read on. The old
// app writes "15:00" and means its own zone by it (UTC when none was chosen),
// and that is what it sends to Google. So `taskZone` reads those times, and the
// planner's zone only shows them.
//
// Pure.

import { safeTimeZone } from "@/app/_components/date-utils";

import { DEFAULT_RULES, parseRules } from "../rules";
import type { RulesDocument } from "../store/types";
import type { PlannerRules } from "../types";
import { steadyZone } from "../view/zone";
import { normalizeHex } from "../view/appearance";
import type { LiveGroup, LiveSettings } from "./rows";

/** A lane whose group has no colour that can be read. */
const NO_COLOR = "#8A8F98";

export interface LiveRules {
  planner: PlannerRules;
  document: RulesDocument;
  /** False when nobody ever chose a zone: "UTC" is what the settings start with. */
  zoneChosen: boolean;
  /** The account's own zone, whatever this desk is read on. Null when it could not be read. */
  accountZone: string | null;
  /**
   * The zone to read the account's stored times in. The account's own; when the
   * settings could not be read, a stored rule's or, failing that, the desk's.
   */
  taskZone: string;
}

/** A lights out earlier than this belongs to the day before (types.ts). */
const NEXT_DAY_HOUR = 6;

const wall = (hour: number) => `${String(hour).padStart(2, "0")}:00`;

/** The old app's waking hours as the planner's, when they make a day. */
function wakingHours(settings: LiveSettings | null): Partial<PlannerRules> {
  const from = settings?.wakeStartHour ?? null;
  const to = settings?.wakeEndHour ?? null;
  if (from === null || to === null || !Number.isInteger(from) || !Number.isInteger(to)) return {};
  if (from < 0 || from > 23 || to < 1 || to > 24) return {};
  // Ends after midnight ("until 2"), or later the same day. Anything else is no day.
  if (to >= NEXT_DAY_HOUR && to <= from) return {};
  const wake = wall(from);
  return {
    wakeByWeekday: [wake, wake, wake, wake, wake, wake, wake],
    lightsOut: wall(to % 24),
    noFocusBefore: wake > DEFAULT_RULES.noFocusBefore ? wake : DEFAULT_RULES.noFocusBefore,
  };
}

/** One lane per group in use. A date in it is an intention until the person's own rules say otherwise. */
function lanesFromGroups(groups: readonly LiveGroup[]): RulesDocument["lanes"] {
  return groups
    .filter((group) => group.archived !== true && (group.name ?? "").trim() !== "")
    .map((group) => ({
      key: group.id,
      label: (group.name ?? "").trim(),
      color: normalizeHex(group.color) ?? NO_COLOR,
      groupIds: [group.id],
      hardDates: false,
    }));
}

export function liveRules(
  settings: LiveSettings | null,
  stored: RulesDocument | null,
  groups: readonly LiveGroup[],
  device: string | null = null,
): LiveRules {
  const chosen = safeTimeZone(settings?.timezone);
  // The device is where the person is; the account's zone is where they last
  // said they were (view/zone.ts).
  const ruled = safeTimeZone(stored?.planner.timeZone);
  const zone = device ?? chosen ?? ruled ?? "UTC";
  // With no zone of its own an account is on UTC to the old app (the push to
  // Google, the names of its notes, the agents), and is told so here.
  const accountZone = settings === null ? null : (chosen ?? "UTC");
  const document: RulesDocument = stored ?? {
    planner: wakingHours(settings),
    lanes: lanesFromGroups(groups),
    feedLabels: {},
  };
  return {
    planner: parseRules({ ...document.planner, timeZone: steadyZone(zone) }),
    document,
    zoneChosen: device !== null || zone !== "UTC",
    accountZone,
    taskZone: steadyZone(accountZone ?? ruled ?? zone),
  };
}
