// What the desk is handed in room view: the same day, quests and money with
// everything private named by one word (ROOM_PRIVATE), and no money at all.
//
// THE DATA IS CHANGED, NOT THE PANES. A title is replaced before any pane, the
// heads-up line or the live region reads it, so a chip, its tooltip, a list a
// screen reader gets and a pane written later all say the same word, and none
// of them has to remember to. A thing keeps its place and its time: only its
// name, its group and where it is are taken away.
//
// WHAT IS PRIVATE is the board's word (calendar-marks.ts `privateGroups`). When
// the board cannot say (it has not been read yet, or there is none), everything
// is private: a name shown for a second on a TV has been shown.
//
// Pure.

import type { MindScreenData, MindSet } from "@/app/lib/v2/mind/types";
import { PLANNED_TASK_PREFIX } from "@/app/lib/v2/plan/plan-for";
import type { Candidate, FixedEvent, PlanInput } from "@/app/lib/v2/types";
import type { PlannedBlock } from "@/app/lib/v2/view/calendar";
import type { DeskScreenData } from "@/app/lib/v2/view/desk-data";
import { ROOM_PRIVATE } from "@/app/lib/v2/view/room";
import type { RoutineRow, RoutinesScreenData } from "@/app/lib/v2/view/routines";
import type { CalendarScreenData, TaskTag, TodayScreenData } from "@/app/lib/v2/view/screen-data";
import { splitTitle, type Stop, type Titled } from "@/app/lib/v2/view/today";

import type { DayValue } from "../day-provider";
import { groupName, groupsOfTask, privateCalendars, privateGroups, type GroupIds, type TaskTags } from "./calendar-marks";

export interface RoomPrivacy {
  calendar(id: string | null): boolean;
  /** A task, or the calendar event a task was pushed to, by its id. */
  task(id: string | null): boolean;
  /** A group's name, on a tag, a lane or a routine. */
  name(label: string | null): boolean;
}

const EVERYTHING: RoomPrivacy = { calendar: () => true, task: () => true, name: () => true };

/** What room view hides, from the saved board (null while it is not known) and the Mind's data. */
export function roomPrivacy(
  set: MindSet | null,
  mind: MindScreenData | null,
  tags: TaskTags,
  groupIds?: GroupIds,
): RoomPrivacy {
  if (set === null || mind === null) return EVERYTHING;
  // Without the notes or the groups the board may still hold private cards, and
  // nothing says which groups and calendars are theirs.
  if (mind.vault === "unread" || mind.groupsUnread === true) return EVERYTHING;
  const closed = new Set(set.regions.filter((region) => region.private).map((region) => region.id));
  if (mind.concerns.length === 0 && set.cards.some((card) => card.ref.kind === "concern" && closed.has(card.region))) {
    return EVERYTHING;
  }
  const groups = privateGroups(set, mind);
  const calendars = new Set(privateCalendars(set, mind));
  const names = new Set(mind.groups.filter((group) => groups.has(group.id)).map((group) => groupName(group.name)));
  return {
    calendar: (id) => id !== null && calendars.has(id),
    task: (id) => id !== null && groupsOfTask(id, mind, tags, groupIds).some((group) => groups.has(group)),
    name: (label) => label !== null && names.has(groupName(label)),
  };
}

function eventHidden(event: Pick<FixedEvent, "id" | "calendarId">, privacy: RoomPrivacy): boolean {
  if (privacy.calendar(event.calendarId) || privacy.task(event.id)) return true;
  return event.id.startsWith(PLANNED_TASK_PREFIX) && privacy.task(event.id.slice(PLANNED_TASK_PREFIX.length));
}

function maskCalendar(calendar: CalendarScreenData, privacy: RoomPrivacy): CalendarScreenData {
  return {
    ...calendar,
    calendars: calendar.calendars.map((entry) => (privacy.calendar(entry.id) ? { ...entry, label: ROOM_PRIVATE } : entry)),
    events: calendar.events.map((event) =>
      eventHidden(event, privacy) ? { ...event, title: ROOM_PRIVATE, location: null } : event,
    ),
  };
}

function maskTag(tag: TaskTag, privacy: RoomPrivacy): TaskTag {
  return privacy.name(tag.label) ? { ...tag, label: ROOM_PRIVATE } : tag;
}

/** Lanes may be the person's own groups, by their names. */
function maskLanes<T extends { label: string }>(lanes: readonly T[], privacy: RoomPrivacy): T[] {
  return lanes.map((lane) => (privacy.name(lane.label) ? { ...lane, label: ROOM_PRIVATE } : lane));
}

function maskRoutines(routines: RoutinesScreenData, privacy: RoomPrivacy): RoutinesScreenData {
  const mask = (row: RoutineRow): RoutineRow =>
    privacy.name(row.tag?.label ?? null) ? { ...row, title: ROOM_PRIVATE, tag: null } : row;
  return { ...routines, today: routines.today.map(mask), later: routines.later.map(mask) };
}

function maskTags(tags: TaskTags, privacy: RoomPrivacy): Record<string, TaskTag> {
  return Object.fromEntries(Object.entries(tags).map(([id, tag]) => [id, maskTag(tag, privacy)]));
}

function maskInput(input: PlanInput, privacy: RoomPrivacy): PlanInput {
  return {
    ...input,
    fixed: input.fixed.map((event) =>
      eventHidden(event, privacy) ? { ...event, title: ROOM_PRIVATE, location: null } : event,
    ),
    candidates: input.candidates.map((candidate) =>
      privacy.task(candidate.id) ? { ...candidate, title: ROOM_PRIVATE } : candidate,
    ),
    existing: input.existing.map((block) =>
      privacy.task(block.taskId) ? { ...block, title: ROOM_PRIVATE } : block,
    ),
  };
}

/** An open task with an hour of its own is no candidate: its name is taken away here. */
function maskPlaced(placed: TodayScreenData["placed"], privacy: RoomPrivacy): TodayScreenData["placed"] {
  return placed?.map((task) => (privacy.task(task.id) ? { ...task, title: ROOM_PRIVATE } : task));
}

function maskToday(today: TodayScreenData, privacy: RoomPrivacy): TodayScreenData {
  return {
    ...today,
    input: maskInput(today.input, privacy),
    placed: maskPlaced(today.placed, privacy),
    lanes: maskLanes(today.lanes, privacy),
    tags: maskTags(today.tags, privacy),
    calendar: today.calendar === null ? null : maskCalendar(today.calendar, privacy),
  };
}

/** The desk as room view may show it. The Mind hides its own cards (mind-pane.tsx). */
export function maskDesk(desk: DeskScreenData, privacy: RoomPrivacy): DeskScreenData {
  const today = maskToday(desk.today, privacy);
  const quests = desk.quests;
  return {
    ...desk,
    today,
    quests:
      quests === null
        ? null
        : {
            ...quests,
            // Quests plans from the day's own input, the same object (desk-data.ts).
            input: quests.input === desk.today.input ? today.input : maskInput(quests.input, privacy),
            placed: maskPlaced(quests.placed, privacy),
            lanes: maskLanes(quests.lanes, privacy),
            tags: maskTags(quests.tags, privacy),
            done: quests.done.map((done) =>
              privacy.task(done.id) || privacy.name(done.tag?.label ?? null)
                ? { ...done, title: ROOM_PRIVATE, tag: done.tag === null ? null : maskTag(done.tag, privacy) }
                : done,
            ),
          },
    money: null,
    routines: desk.routines ? maskRoutines(desk.routines, privacy) : desk.routines,
  };
}

const HIDDEN: Titled = { ...splitTitle(ROOM_PRIVATE) };

/** The day as room view may show it: every name in its view, and nothing it does. */
export function maskDay(day: DayValue, privacy: RoomPrivacy): DayValue {
  const { input } = day.data;
  const fixed = new Map(input.fixed.map((event) => [event.id, event]));
  const taskOf = new Map(day.plan.blocks.map((block) => [block.id, block.taskId]));
  const stopHidden = (stop: Stop): boolean => {
    if (stop.source === "block") return privacy.task(taskOf.get(stop.id) ?? null);
    const event = fixed.get(stop.id);
    // A task planned on this page is a fixed event the input does not hold.
    return eventHidden({ id: stop.id, calendarId: event?.calendarId ?? null }, privacy);
  };

  // The lists and the last sentence carry words and no id, so they are matched
  // by the names just hidden. Two things of one name are then both hidden.
  const events = input.fixed.filter((event) => eventHidden(event, privacy)).map((event) => event.title);
  const open: readonly Candidate[] = [...input.candidates, ...(day.data.placed ?? [])];
  const tasks = open.filter((task) => privacy.task(task.id)).map((task) => task.title);
  const stopped = day.view.stops.filter(stopHidden).map((stop) => stop.full);
  const names = new Set([...events, ...tasks, ...stopped]);
  const short = [...names].map((name) => splitTitle(name).title);
  const maskLine = <T extends Titled>(line: T): T => (names.has(line.full) ? { ...line, ...HIDDEN } : line);

  return {
    ...day,
    data: maskToday(day.data, privacy),
    view: {
      ...day.view,
      allDay: day.view.allDay.map((title) => (names.has(title) ? ROOM_PRIVATE : title)),
      stops: day.view.stops.map((stop) =>
        stopHidden(stop)
          ? { ...stop, ...HIDDEN, identity: null, reason: stop.source === "fixed" ? "" : stop.reason }
          : stop,
      ),
      lanes: maskLanes(day.view.lanes, privacy),
      notToday: day.view.notToday.map(maskLine),
      pastDue: day.view.pastDue.map((line) =>
        names.has(line.full) ? { ...line, ...HIDDEN, identity: null } : line,
      ),
    },
    said: day.said !== null && short.some((name) => day.said?.includes(name)) ? null : day.said,
    planned: day.planned.map((block: PlannedBlock) =>
      privacy.task(block.taskId ?? null) ? { ...block, title: ROOM_PRIVATE } : block,
    ),
  };
}
