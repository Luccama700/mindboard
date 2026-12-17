"use client";

import {
  DndContext,
  DragOverlay,
  MouseSensor,
  useDraggable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { freeIntervalsForDay } from "@/app/lib/snapshots/schedule";
import { busyFromDayItems, rtaskEffectiveTiming } from "@/app/lib/snapshots/gap-plan";
import { zonedClockMinutes } from "@/app/lib/snapshots/zoned-time";
import type { CalendarItem } from "./calendar-types";
import { formatClockTime, formatHourLabel } from "./date-utils";
import { eventMinutes } from "./event-time";
import { formatSignedChange } from "./money";

const WEEKDAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const START_HOUR = 6;
const END_HOUR = 24;
const HOUR_HEIGHT = 42;
const SNAP_MINUTES = 15;
const DEFAULT_TASK_MINUTES = 30;
const LABEL_MIN_MINUTES = 45;

type TaskItem = Extract<CalendarItem, { kind: "task" }>;
type EventItem = Extract<CalendarItem, { kind: "event" }>;
type RtaskItem = Extract<CalendarItem, { kind: "rtask" }>;

function toDateKey(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function addDays(date: Date, count: number) {
  const next = new Date(date);
  next.setDate(date.getDate() + count);
  return next;
}

function startOfWeek(date: Date) {
  return addDays(date, -date.getDay());
}

function timeToMinutes(time: string) {
  const [h, m] = time.split(":").map(Number);
  return h * 60 + m;
}

function minutesToTime(minutes: number) {
  const clamped = Math.max(0, Math.min(minutes, 23 * 60 + 45));
  const hh = String(Math.floor(clamped / 60)).padStart(2, "0");
  const mm = String(clamped % 60).padStart(2, "0");
  return `${hh}:${mm}`;
}

function blockStyle(startMinutes: number, endMinutes: number) {
  const start = Math.min(
    Math.max(startMinutes, START_HOUR * 60),
    END_HOUR * 60 - 30,
  );
  const end = Math.max(Math.min(endMinutes, END_HOUR * 60), start + 30);
  const top = ((start - START_HOUR * 60) / 60) * HOUR_HEIGHT;
  const rawHeight = ((end - start) / 60) * HOUR_HEIGHT;

  return {
    top: `${top}px`,
    height: `${Math.max(rawHeight, 32)}px`,
  };
}

function timedStyle(item: EventItem, timeZone: string | null) {
  return blockStyle(
    eventMinutes(item.start, timeZone),
    eventMinutes(item.end, timeZone),
  );
}

function formatRange(item: EventItem, timeZone: string | null) {
  if (item.allDay) return "all day";
  return `${formatClockTime(item.start, timeZone)} – ${formatClockTime(item.end, timeZone)}`;
}

function buildWeek(selected: string) {
  const start = startOfWeek(new Date(`${selected}T00:00:00`));
  return Array.from({ length: 7 }, (_, index) => addDays(start, index));
}

function taskMinutes(item: TaskItem): { start: number; end: number } | null {
  if (!item.dueTime) return null;
  const start = timeToMinutes(item.dueTime.slice(0, 5));
  return { start, end: start + (item.durationMin ?? DEFAULT_TASK_MINUTES) };
}

// Soft-placed (plannedStart) rules render as advisory ghosts via
// plannedRtaskMinutes; committed timing (slot ?? due_time) comes from
// rtaskEffectiveTiming instead.
function plannedRtaskMinutes(
  item: RtaskItem,
): { start: number; end: number } | null {
  if (!item.plannedStart) return null;
  const start = timeToMinutes(item.plannedStart.slice(0, 5));
  const minutes =
    item.plannedMinutes ?? item.durationMin ?? DEFAULT_TASK_MINUTES;
  return { start, end: start + minutes };
}

type DragData =
  | { kind: "task"; id: string; dateKey: string }
  | {
      kind: "task-timed";
      id: string;
      dateKey: string;
      startMinutes: number;
      durationMin: number;
    }
  | { kind: "task-resize"; id: string; durationMin: number }
  | {
      kind: "event-timed";
      id: string;
      dateKey: string;
      startMinutes: number;
      endMinutes: number;
    }
  | { kind: "event-allday"; id: string; dateKey: string }
  | {
      kind: "rtask-planned";
      id: string;
      ruleId: string;
      dateKey: string;
      minutes: number;
    }
  | {
      kind: "rtask-slot";
      id: string;
      ruleId: string;
      dateKey: string;
      startMinutes: number;
      minutes: number;
      // True when the position comes from the rule's due_time and no slot row
      // exists yet: the drag-above-grid unpin gesture has nothing to clear.
      slotless?: boolean;
    };

export type RescheduleEvent = {
  itemId: string;
  startDateKey: string;
  newStartMinutes: number | null;
  newEndMinutes: number | null;
  newDateKey: string;
};

export type RescheduleTask = {
  taskId: string;
  newDateKey: string;
  // undefined = keep the current time; null = clear it; "HH:MM" = set it.
  newTime?: string | null;
};

function TaskChip({ item, dateKey }: { item: TaskItem; dateKey: string }) {
  const draggable = useDraggable({
    id: `task-${item.id}`,
    data: { kind: "task", id: item.id, dateKey } satisfies DragData,
  });
  const { attributes, listeners, setNodeRef, isDragging } = draggable;

  return (
    <div
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      className={`truncate px-1.5 py-1 text-[10px] font-bold text-accent-fg cursor-grab ${
        isDragging ? "opacity-30" : ""
      }`}
      style={{ backgroundColor: item.color }}
    >
      {item.title}
    </div>
  );
}

// A time-blocked task: hollow (outlined) so owned blocks read differently
// from solid Google events; ⇅ marks a block mirrored to Google.
function TimedTaskBlock({
  item,
  dateKey,
}: {
  item: TaskItem;
  dateKey: string;
}) {
  const minutes = taskMinutes(item)!;
  const draggable = useDraggable({
    id: `task-timed-${item.id}`,
    data: {
      kind: "task-timed",
      id: item.id,
      dateKey,
      startMinutes: minutes.start,
      durationMin: item.durationMin ?? DEFAULT_TASK_MINUTES,
    } satisfies DragData,
  });
  const {
    attributes: resizeAttributes,
    listeners: resizeListeners,
    setNodeRef: setResizeRef,
  } = useDraggable({
    id: `task-resize-${item.id}`,
    data: {
      kind: "task-resize",
      id: item.id,
      durationMin: item.durationMin ?? DEFAULT_TASK_MINUTES,
    } satisfies DragData,
  });
  const { attributes, listeners, setNodeRef, isDragging } = draggable;

  return (
    <div
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      className={`absolute left-1 right-1 overflow-hidden rounded-lg border-2 bg-page/85 px-1.5 py-0.5 cursor-grab z-10 transition-[opacity,box-shadow,border-color] duration-[120ms] ease-signal hover:bg-card-hover ${
        isDragging ? "opacity-30" : ""
      }`}
      style={{
        ...blockStyle(minutes.start, minutes.end),
        borderColor: item.color,
      }}
    >
      <p className="truncate text-[11px] font-bold text-fg">
        {item.pushed && <span aria-hidden>⇅ </span>}
        {item.title}
      </p>
      <p className="truncate text-[10px] text-muted">
        {minutesToTime(minutes.start)} – {minutesToTime(minutes.end)}
      </p>
      <div
        ref={setResizeRef}
        {...resizeAttributes}
        {...resizeListeners}
        aria-label={`resize ${item.title}`}
        className="absolute left-0 right-0 bottom-0 h-3 cursor-ns-resize"
      >
        <div className="mx-auto mt-1 h-0.5 w-6" style={{ backgroundColor: item.color }} />
      </div>
    </div>
  );
}

// A recurring occurrence with THREE states, one unconditional useDraggable so
// hook order never shifts. A committed slot (slotStart) or a timed rule both
// render as a bold, border-2 dashed hollow block, and both drag: moving a
// rule-timed occurrence writes a that-day slot override (the rule's default
// time is untouched on other days; unpin restores it). A soft-placed untimed
// rule (plannedStart, no slot) renders as a lighter advisory ghost — 1px dashed
// border, dimmed, muted title, an "auto" time line, an inline ✓ to approve it —
// and is itself draggable into a committed slot. Position precedence: slot >
// dueTime > planned. All strike + dim once completed today.
function RecurringTaskBlock({
  item,
  dateKey,
  onScheduleRtask,
}: {
  item: RtaskItem;
  dateKey: string;
  onScheduleRtask: WeekViewProps["onScheduleRtask"];
}) {
  const hasSlot = item.slotStart !== null;
  const isPlanned =
    item.dueTime === null &&
    item.plannedStart !== null &&
    item.slotStart === null;
  const ruleTimedNoSlot = item.dueTime !== null && item.slotStart === null;

  // slot ?? dueTime wins; a bare planned ghost falls back to its advisory span.
  const effective = rtaskEffectiveTiming(item);
  const planned = plannedRtaskMinutes(item);
  const block =
    effective !== null
      ? {
          start: timeToMinutes(effective.time.slice(0, 5)),
          minutes: effective.minutes,
        }
      : planned !== null
        ? { start: planned.start, minutes: planned.end - planned.start }
        : null;

  // A rule-timed occurrence shares the slot drag shape: its drop writes a
  // that-day slot (fromDateKey clears nothing — there is no source slot).
  const dragData: DragData | null =
    (hasSlot || ruleTimedNoSlot) && block
      ? {
          kind: "rtask-slot",
          id: item.id,
          ruleId: item.ruleId,
          dateKey,
          startMinutes: block.start,
          minutes: block.minutes,
          slotless: ruleTimedNoSlot,
        }
      : isPlanned && block
        ? {
            kind: "rtask-planned",
            id: item.id,
            ruleId: item.ruleId,
            dateKey,
            minutes: block.minutes,
          }
        : null;

  const enabled = !item.done && dragData !== null;
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: `rtask-drag-${item.id}`,
    disabled: !enabled,
    data: dragData ?? undefined,
  });

  if (!block) return null;
  const start = block.start;
  const end = block.start + block.minutes;
  const dragBind = enabled
    ? { ref: setNodeRef, ...attributes, ...listeners }
    : {};
  // Short blocks can't fit two stacked lines inside their clamped height —
  // collapse to one truncated line so nothing clips. Uses the same clamps as
  // blockStyle so grid-edge blocks (e.g. 23:45) compare against their real
  // rendered height, not their nominal span.
  const clampedStart = Math.min(
    Math.max(start, START_HOUR * 60),
    END_HOUR * 60 - 30,
  );
  const clampedEnd = Math.max(Math.min(end, END_HOUR * 60), clampedStart + 30);
  const compact =
    Math.max(((clampedEnd - clampedStart) / 60) * HOUR_HEIGHT, 32) < 40;

  if (hasSlot || item.dueTime !== null) {
    return (
      <div
        {...dragBind}
        className={`absolute left-1 right-1 overflow-hidden rounded-lg border-2 border-dashed bg-page/85 px-1.5 z-10 transition-[opacity,box-shadow,border-color] duration-[120ms] ease-signal hover:bg-card-hover ${
          compact ? "flex items-center py-0" : "py-0.5"
        } ${
          enabled ? "cursor-grab" : ""
        } ${isDragging ? "opacity-30" : ""} ${item.done ? "opacity-50" : ""}`}
        style={{
          ...blockStyle(start, end),
          borderColor: item.color,
        }}
      >
        {compact ? (
          <p
            className={`truncate text-[11px] font-bold text-fg ${
              item.done ? "line-through" : ""
            }`}
          >
            <span aria-hidden>↻ </span>
            {item.title}
            <span className="font-normal text-muted">
              {" "}
              · {minutesToTime(start)}
            </span>
          </p>
        ) : (
          <>
            <p
              className={`truncate text-[11px] font-bold text-fg ${
                item.done ? "line-through" : ""
              }`}
            >
              <span aria-hidden>↻ </span>
              {item.title}
            </p>
            <p className="truncate text-[10px] text-muted">
              {minutesToTime(start)} – {minutesToTime(end)}
            </p>
          </>
        )}
      </div>
    );
  }

  return (
    <div
      {...dragBind}
      className={`absolute left-1 right-1 overflow-hidden rounded-lg border border-dashed bg-page/85 px-1.5 z-10 transition-[opacity,box-shadow,border-color] duration-[120ms] ease-signal hover:bg-card-hover ${
        compact ? "flex items-center py-0" : "py-0.5"
      } ${
        enabled ? "cursor-grab" : ""
      } ${isDragging ? "opacity-30" : ""} ${
        item.done ? "opacity-50" : "opacity-70"
      }`}
      style={{
        ...blockStyle(start, end),
        borderColor: item.color,
      }}
    >
      {!item.done && (
        <button
          type="button"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            onScheduleRtask({
              ruleId: item.ruleId,
              occurredOn: dateKey,
              start: item.plannedStart!.slice(0, 5),
              durationMin: block.minutes,
            });
          }}
          aria-label={`approve ${item.title}`}
          className="tap-44 absolute right-0.5 top-0.5 z-20 flex h-6 w-6 items-center justify-center rounded text-[11px] text-positive transition-colors hover:bg-positive-wash"
        >
          ✓
        </button>
      )}
      {compact ? (
        <p
          className={`truncate pr-6 text-[11px] text-muted ${
            item.done ? "line-through" : ""
          }`}
        >
          <span aria-hidden>↻ </span>
          {item.title} · ~{minutesToTime(start)} · auto
        </p>
      ) : (
        <>
          <p
            className={`truncate text-[11px] text-muted ${
              item.done ? "line-through" : ""
            }`}
          >
            <span aria-hidden>↻ </span>
            {item.title}
          </p>
          <p className="truncate text-[10px] text-muted">
            ~{minutesToTime(start)} – {minutesToTime(end)} · auto
          </p>
        </>
      )}
    </div>
  );
}

function AllDayEventChip({
  item,
  dateKey,
}: {
  item: EventItem;
  dateKey: string;
}) {
  const isWritable = item.writable !== false;
  const draggable = useDraggable({
    id: `event-allday-${item.id}`,
    disabled: !isWritable,
    data: { kind: "event-allday", id: item.id, dateKey } satisfies DragData,
  });
  const { attributes, listeners, setNodeRef, isDragging } = draggable;

  return (
    <div
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      className={`truncate px-1.5 py-1 text-[10px] font-bold text-accent-fg ${
        isWritable ? "cursor-grab" : "cursor-default opacity-60"
      } ${isDragging ? "opacity-30" : ""}`}
      style={{ backgroundColor: item.color }}
    >
      {item.title}
    </div>
  );
}

// An untimed recurring occurrence in the due row: dashed outline, ↻ prefix,
// non-draggable and non-clickable. Struck + dimmed once done today.
function RtaskDueChip({ item }: { item: RtaskItem }) {
  return (
    <div
      className={`truncate rounded border border-dashed px-1.5 py-1 text-[10px] font-bold ${
        item.done ? "line-through opacity-50" : ""
      }`}
      style={{ color: item.color, borderColor: item.color }}
    >
      <span aria-hidden>↻ </span>
      {item.title}
    </div>
  );
}

function TimedEventBlock({
  item,
  dateKey,
  timeZone,
}: {
  item: EventItem;
  dateKey: string;
  timeZone: string | null;
}) {
  const isWritable = item.writable !== false;
  const draggable = useDraggable({
    id: `event-timed-${item.id}`,
    disabled: !isWritable,
    data: {
      kind: "event-timed",
      id: item.id,
      dateKey,
      startMinutes: eventMinutes(item.start, timeZone),
      endMinutes: eventMinutes(item.end, timeZone),
    } satisfies DragData,
  });
  const { attributes, listeners, setNodeRef, isDragging } = draggable;

  return (
    <div
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      className={`absolute left-1 right-1 overflow-hidden rounded-lg px-1.5 py-1 text-accent-fg shadow-[inset_2px_0_0_rgba(0,0,0,0.35)] transition-[opacity,box-shadow,border-color] duration-[120ms] ease-signal hover:brightness-110 ${
        isWritable ? "cursor-grab" : "cursor-default opacity-60"
      } ${isDragging ? "opacity-30" : ""}`}
      style={{
        ...timedStyle(item, timeZone),
        backgroundColor: item.color,
      }}
    >
      <p className="truncate text-[11px] font-bold">{item.title}</p>
      <p className="truncate text-[10px]">{formatRange(item, timeZone)}</p>
    </div>
  );
}

function FinanceChip({
  item,
}: {
  item: Extract<CalendarItem, { kind: "finance" }>;
}) {
  return (
    <div
      className="truncate px-1.5 py-1 text-[10px] font-bold text-accent-fg"
      style={{ backgroundColor: item.color }}
    >
      {formatSignedChange(item.amount, item.direction, item.currency)}
    </div>
  );
}

function DragPreview({
  item,
  timeZone,
}: {
  item: CalendarItem;
  timeZone: string | null;
}) {
  if (item.kind === "finance") return null;
  if (item.kind === "rtask") {
    const timing = rtaskEffectiveTiming(item);
    const minutes = timing
      ? timing.minutes
      : (item.plannedMinutes ?? item.durationMin ?? DEFAULT_TASK_MINUTES);
    const height = Math.max((minutes / 60) * HOUR_HEIGHT, 32);
    return (
      <div
        className="overflow-hidden rounded-lg border border-dashed bg-page/85 px-1.5 py-0.5 shadow-lg"
        style={{ width: "9rem", height: `${height}px`, borderColor: item.color }}
      >
        <p className="truncate text-[11px] font-bold text-fg">
          <span aria-hidden>↻ </span>
          {item.title}
        </p>
      </div>
    );
  }
  const color = item.color;
  if (item.kind === "task" || item.allDay) {
    return (
      <div
        className="truncate px-1.5 py-1 text-[10px] font-bold text-accent-fg shadow-lg"
        style={{ backgroundColor: color }}
      >
        {item.title}
      </div>
    );
  }
  return (
    <div
      className="px-1.5 py-1 text-accent-fg shadow-lg"
      style={{
        backgroundColor: color,
        width: "9rem",
        height: timedStyle(item, timeZone).height,
      }}
    >
      <p className="truncate text-[11px] font-bold">{item.title}</p>
      <p className="truncate text-[10px]">{formatRange(item, timeZone)}</p>
    </div>
  );
}

// Underlay rects need honest heights: no 32px floor, clipped to the grid.
function underlayStyle(startMinutes: number, endMinutes: number) {
  const start = Math.max(startMinutes, START_HOUR * 60);
  const end = Math.min(endMinutes, END_HOUR * 60);
  if (end <= start) return null;
  return {
    top: `${((start - START_HOUR * 60) / 60) * HOUR_HEIGHT}px`,
    height: `${((end - start) / 60) * HOUR_HEIGHT}px`,
  };
}

// All free waking time, drawn under the events. Busy = timed events plus
// time-blocked tasks. Stretches of 45+ minutes show their duration and a
// plan ◇ handoff; shorter slivers are silent shading.
function FreeGapUnderlay({
  events,
  timedTasks,
  recurring,
  dateKey,
  now,
  timeZone,
  wakeStartHour,
  wakeEndHour,
}: {
  events: EventItem[];
  timedTasks: TaskItem[];
  recurring: RtaskItem[];
  dateKey: string;
  now: Date;
  timeZone: string | null;
  wakeStartHour: number;
  wakeEndHour: number;
}) {
  // Shared busy-builder so the underlay and the gap planner can't drift. It
  // counts timed events, time-blocked tasks, and TIMED recurring only — planned
  // ghosts (dueTime null) never enter the busy math.
  const busy = busyFromDayItems(
    dateKey,
    [...events, ...timedTasks, ...recurring],
    timeZone,
  );

  const intervals = freeIntervalsForDay({
    events: busy,
    dateKey,
    now,
    wakeStartHour,
    wakeEndHour,
    timeZone,
  });

  return (
    <>
      {intervals.map((interval) => {
        const style = underlayStyle(
          interval.startMinutes,
          interval.endMinutes,
        );
        if (!style) return null;
        const hours = Math.round((interval.minutes / 60) * 10) / 10;
        return (
          <div
            key={interval.startMinutes}
            className="absolute left-0 right-0 bg-positive-wash pointer-events-none"
            style={style}
          >
            {interval.minutes >= LABEL_MIN_MINUTES && (
              <div className="flex items-start justify-between px-1 pt-0.5">
                <span className="text-[9px] text-positive">{hours}h</span>
                <Link
                  href="/plan"
                  className="pointer-events-auto -m-2.5 p-2.5 text-[9px] text-muted hover:text-fg transition-colors"
                >
                  plan ◇
                </Link>
              </div>
            )}
          </div>
        );
      })}
    </>
  );
}

type WeekViewProps = {
  selected: string;
  today: string;
  // The user's stored zone (null = device); see DashboardCalendar's prop note.
  timeZone: string | null;
  itemsByDate: Map<string, CalendarItem[]>;
  onSelect: (key: string) => void;
  onRescheduleEvent: (e: RescheduleEvent) => void;
  onRescheduleTask: (t: RescheduleTask) => void;
  onResizeTask?: (taskId: string, durationMin: number) => void;
  onScheduleRtask: (p: {
    ruleId: string;
    occurredOn: string;
    start: string;
    durationMin: number;
    fromDateKey?: string;
  }) => void;
  onClearRtaskSlot: (ruleId: string, occurredOn: string) => void;
  wakeStartHour?: number;
  wakeEndHour?: number;
};

export function WeekView({
  selected,
  today,
  timeZone,
  itemsByDate,
  onSelect,
  onRescheduleEvent,
  onRescheduleTask,
  onResizeTask,
  onScheduleRtask,
  onClearRtaskSlot,
  wakeStartHour = 8,
  wakeEndHour = 22,
}: WeekViewProps) {
  const week = buildWeek(selected);
  const timedRef = useRef<HTMLDivElement>(null);
  const scrollerRef = useRef<HTMLDivElement>(null);

  // On a phone the grid is wider than the screen (seven columns need 43rem)
  // and scrolls sideways, starting at Sunday: on a Wednesday the first thing
  // the week showed was three days that were already over. Bring the selected
  // day (today, on arrival) to the first column after the pinned hour gutter.
  // Only when it is not already fully in view, so tapping a visible day does
  // not make the grid jump under the finger. A no-op wherever the grid fits.
  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller || scroller.scrollWidth <= scroller.clientWidth) return;
    const column = scroller.querySelector<HTMLElement>(
      `[data-week-day="${selected}"]`,
    );
    if (!column) return;
    const gutter = 56; // the 3.5rem hour column, pinned with sticky left-0
    const box = scroller.getBoundingClientRect();
    const rect = column.getBoundingClientRect();
    const visible =
      rect.left >= box.left + gutter - 1 && rect.right <= box.right + 1;
    if (visible) return;
    scroller.scrollLeft = Math.max(
      0,
      rect.left - box.left + scroller.scrollLeft - gutter,
    );
  }, [selected]);
  const [activeItem, setActiveItem] = useState<CalendarItem | null>(null);

  const now = new Date();
  const nowMinutes = zonedClockMinutes(now.getTime(), timeZone);

  // Mouse-only on purpose: drag-to-reschedule is a desktop affordance. On
  // touch it fought scrolling (and needed touch-action: none on every chip),
  // so mobile taps through to the selected-day list / edit panels instead.
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
  );

  const hourLabels = Array.from(
    { length: END_HOUR - START_HOUR + 1 },
    (_, index) => START_HOUR + index,
  );
  const weekHeight = (END_HOUR - START_HOUR) * HOUR_HEIGHT;

  function shiftDateKey(dateKey: string, days: number): string {
    const date = new Date(`${dateKey}T00:00:00`);
    return toDateKey(addDays(date, days));
  }

  function columnWidth(): number {
    const grid = timedRef.current;
    if (!grid) return 1;
    const total = grid.getBoundingClientRect().width;
    return Math.max((total - 56) / 7, 1); // 56 = 3.5rem left column
  }

  function findItem(itemId: string): CalendarItem | null {
    for (const items of itemsByDate.values()) {
      const match = items.find((i) => i.id === itemId);
      if (match) return match;
    }
    return null;
  }

  // Where (in day-minutes) the dragged element's top edge landed, or null when
  // it ended outside the hour grid.
  function droppedMinutes(event: DragEndEvent): number | null {
    const grid = timedRef.current;
    const translated = event.active.rect.current.translated;
    if (!grid || !translated) return null;
    const gridRect = grid.getBoundingClientRect();
    if (
      translated.top < gridRect.top - 8 ||
      translated.top > gridRect.bottom
    ) {
      return null;
    }
    const raw =
      ((translated.top - gridRect.top) / HOUR_HEIGHT) * 60 + START_HOUR * 60;
    const snapped = Math.round(raw / SNAP_MINUTES) * SNAP_MINUTES;
    return Math.max(
      START_HOUR * 60,
      Math.min(snapped, END_HOUR * 60 - SNAP_MINUTES),
    );
  }

  function handleDragStart(event: DragStartEvent) {
    const data = event.active.data.current as DragData | undefined;
    if (!data || data.kind === "task-resize") return;
    const item = findItem(data.id);
    if (item) setActiveItem(item);
  }

  function handleDragEnd(event: DragEndEvent) {
    setActiveItem(null);
    const data = event.active.data.current as DragData | undefined;
    if (!data) return;

    const colW = columnWidth();
    const dayShift = Math.round(event.delta.x / colW);

    if (data.kind === "task-resize") {
      const minuteDelta =
        Math.round((event.delta.y / HOUR_HEIGHT) * 60 / SNAP_MINUTES) *
        SNAP_MINUTES;
      if (minuteDelta === 0) return;
      const next = Math.max(SNAP_MINUTES, data.durationMin + minuteDelta);
      onResizeTask?.(data.id, next);
      return;
    }

    if (data.kind === "task") {
      const minutes = droppedMinutes(event);
      if (minutes !== null) {
        // Dropped inside the hour grid: the task becomes a time-block.
        onRescheduleTask({
          taskId: data.id,
          newDateKey: dayShift === 0 ? data.dateKey : shiftDateKey(data.dateKey, dayShift),
          newTime: minutesToTime(minutes),
        });
        return;
      }
      if (dayShift === 0) return;
      onRescheduleTask({
        taskId: data.id,
        newDateKey: shiftDateKey(data.dateKey, dayShift),
      });
      return;
    }

    if (data.kind === "task-timed") {
      const grid = timedRef.current;
      const translated = event.active.rect.current.translated;
      if (grid && translated) {
        const gridRect = grid.getBoundingClientRect();
        if (translated.top < gridRect.top - 12) {
          // Dragged back up into the all-day row: the block dissolves.
          onRescheduleTask({
            taskId: data.id,
            newDateKey:
              dayShift === 0
                ? data.dateKey
                : shiftDateKey(data.dateKey, dayShift),
            newTime: null,
          });
          return;
        }
      }
      const rawMinuteShift = (event.delta.y / HOUR_HEIGHT) * 60;
      const minuteShift =
        Math.round(rawMinuteShift / SNAP_MINUTES) * SNAP_MINUTES;
      if (dayShift === 0 && minuteShift === 0) return;
      const newStart = Math.max(
        START_HOUR * 60,
        Math.min(data.startMinutes + minuteShift, END_HOUR * 60 - SNAP_MINUTES),
      );
      onRescheduleTask({
        taskId: data.id,
        newDateKey:
          dayShift === 0 ? data.dateKey : shiftDateKey(data.dateKey, dayShift),
        newTime: minutesToTime(newStart),
      });
      return;
    }

    if (data.kind === "rtask-planned") {
      const minutes = droppedMinutes(event);
      if (minutes === null) return;
      const occurredOn =
        dayShift === 0 ? data.dateKey : shiftDateKey(data.dateKey, dayShift);
      onScheduleRtask({
        ruleId: data.ruleId,
        occurredOn,
        start: minutesToTime(minutes),
        durationMin: data.minutes,
        fromDateKey: occurredOn !== data.dateKey ? data.dateKey : undefined,
      });
      return;
    }

    if (data.kind === "rtask-slot") {
      const grid = timedRef.current;
      const translated = event.active.rect.current.translated;
      if (grid && translated) {
        const gridRect = grid.getBoundingClientRect();
        if (translated.top < gridRect.top - 12) {
          // Dragged back up above the grid: the commitment dissolves. Clear the
          // ORIGINAL day's slot. A rule-timed occurrence has no slot to clear —
          // returning avoids a pointless delete plus a sticky null override.
          if (!data.slotless) onClearRtaskSlot(data.ruleId, data.dateKey);
          return;
        }
      }
      const minutes = droppedMinutes(event);
      if (minutes === null) return;
      const occurredOn =
        dayShift === 0 ? data.dateKey : shiftDateKey(data.dateKey, dayShift);
      onScheduleRtask({
        ruleId: data.ruleId,
        occurredOn,
        start: minutesToTime(minutes),
        durationMin: data.minutes,
        fromDateKey: occurredOn !== data.dateKey ? data.dateKey : undefined,
      });
      return;
    }

    if (data.kind === "event-allday") {
      if (dayShift === 0) return;
      const newDateKey = shiftDateKey(data.dateKey, dayShift);
      onRescheduleEvent({
        itemId: data.id,
        startDateKey: data.dateKey,
        newDateKey,
        newStartMinutes: null,
        newEndMinutes: null,
      });
      return;
    }

    if (data.kind === "event-timed") {
      const rawMinuteShift = (event.delta.y / HOUR_HEIGHT) * 60;
      const minuteShift =
        Math.round(rawMinuteShift / SNAP_MINUTES) * SNAP_MINUTES;
      if (dayShift === 0 && minuteShift === 0) return;
      const newDateKey = shiftDateKey(data.dateKey, dayShift);
      const duration = data.endMinutes - data.startMinutes;
      const newStart = data.startMinutes + minuteShift;
      const newEnd = newStart + duration;
      onRescheduleEvent({
        itemId: data.id,
        startDateKey: data.dateKey,
        newDateKey,
        newStartMinutes: newStart,
        newEndMinutes: newEnd,
      });
    }
  }

  return (
    <DndContext
      // Stable id: dnd-kit's auto-incremented context id drifts between the
      // server and client render passes, which breaks hydration on the
      // aria-describedby it stamps on every draggable.
      id="week-grid-dnd"
      sensors={sensors}
      onDragStart={handleDragStart}
      onDragEnd={handleDragEnd}
      onDragCancel={() => setActiveItem(null)}
    >
      {/* The hour gutter is pinned (sticky left-0) in all three bands, so the
          hours stay readable while the days scroll under a thumb, and the
          scroll settles on a day boundary instead of mid-column. */}
      <div
        ref={scrollerRef}
        className="overflow-x-auto overscroll-x-contain snap-x snap-proximity scroll-pl-14 border border-line rounded-xl"
      >
        <div className="min-w-[43rem] bg-page">
          <div className="grid grid-cols-[3.5rem_repeat(7,minmax(0,1fr))] border-b border-line">
            <div className="sticky left-0 z-30 border-r border-line bg-page" />
            {week.map((date) => {
              const key = toDateKey(date);
              const isSelected = selected === key;
              const isToday = key === today;

              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => onSelect(key)}
                  data-week-day={key}
                  className={`min-h-16 snap-start border-r border-line px-2 py-2 text-center transition-colors last:border-r-0 ${
                    isSelected ? "bg-card" : "bg-page"
                  }`}
                >
                  <p className="text-[9px] tracking-widest uppercase text-muted">
                    {WEEKDAYS[date.getDay()]}
                  </p>
                  <p
                    className={`mx-auto mt-1 flex h-9 w-9 items-center justify-center text-xl ${
                      isToday
                        ? "rounded-full bg-accent text-accent-fg"
                        : "text-fg"
                    }`}
                  >
                    {date.getDate()}
                  </p>
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-[3.5rem_repeat(7,minmax(0,1fr))] border-b border-line">
            <div className="sticky left-0 z-30 border-r border-line bg-page px-2 py-2 text-[9px] tracking-widest uppercase text-muted">
              due
            </div>
            {week.map((date) => {
              const key = toDateKey(date);
              const allDayItems = (itemsByDate.get(key) ?? []).filter(
                (item): item is Exclude<CalendarItem, { kind: "rtask" }> =>
                  (item.kind === "task" && !item.dueTime) ||
                  item.kind === "finance" ||
                  (item.kind === "event" && item.allDay),
              );
              const dueRtasks = (itemsByDate.get(key) ?? []).filter(
                (item): item is RtaskItem =>
                  item.kind === "rtask" &&
                  item.dueTime === null &&
                  item.plannedStart === null &&
                  item.slotStart === null,
              );

              return (
                <div
                  key={key}
                  onClick={() => onSelect(key)}
                  className={`min-h-24 border-r border-line p-1.5 text-left last:border-r-0 ${
                    key === today ? "bg-card" : ""
                  }`}
                >
                  <div className="space-y-1">
                    {allDayItems.slice(0, 2).map((item) =>
                      item.kind === "task" ? (
                        <TaskChip
                          key={`${item.kind}-${item.id}`}
                          item={item}
                          dateKey={key}
                        />
                      ) : item.kind === "finance" ? (
                        <FinanceChip
                          key={`${item.kind}-${item.id}`}
                          item={item}
                        />
                      ) : (
                        <AllDayEventChip
                          key={`${item.kind}-${item.id}`}
                          item={item}
                          dateKey={key}
                        />
                      ),
                    )}
                    {allDayItems.length > 2 && (
                      <span className="inline-flex h-5 items-center border border-line-subtle rounded-full px-2 text-[10px] text-muted">
                        +{allDayItems.length - 2} more
                      </span>
                    )}
                    {dueRtasks.map((item) => (
                      <RtaskDueChip key={`rtask-${item.id}`} item={item} />
                    ))}
                  </div>
                </div>
              );
            })}
          </div>

          <div
            ref={timedRef}
            className="grid grid-cols-[3.5rem_repeat(7,minmax(0,1fr))]"
            style={{ height: weekHeight }}
          >
            <div className="sticky left-0 z-30 border-r border-line bg-page">
              {hourLabels.slice(0, -1).map((hour, index) => (
                <div
                  key={hour}
                  className="absolute left-0 right-0 border-t border-line px-1 pt-1 text-right text-[10px] text-muted"
                  style={{ top: index * HOUR_HEIGHT }}
                >
                  {formatHourLabel(hour)}
                </div>
              ))}
            </div>

            {week.map((date) => {
              const key = toDateKey(date);
              const dayItems = itemsByDate.get(key) ?? [];
              const timedItems = dayItems.filter(
                (item): item is EventItem =>
                  item.kind === "event" && !item.allDay,
              );
              const timedTasks = dayItems.filter(
                (item): item is TaskItem =>
                  item.kind === "task" && item.dueTime !== null,
              );
              const recurringItems = dayItems.filter(
                (item): item is RtaskItem =>
                  item.kind === "rtask" &&
                  (item.dueTime !== null ||
                    item.plannedStart !== null ||
                    item.slotStart !== null),
              );
              const isToday = key === today;
              const nowTop =
                ((nowMinutes - START_HOUR * 60) / 60) * HOUR_HEIGHT;

              return (
                <div
                  key={key}
                  onClick={() => onSelect(key)}
                  className={`relative border-r border-line text-left last:border-r-0 ${
                    isToday ? "bg-card" : ""
                  }`}
                >
                  {hourLabels.slice(0, -1).map((hour, index) => (
                    <div
                      key={hour}
                      className="absolute left-0 right-0 border-t border-line"
                      style={{ top: index * HOUR_HEIGHT }}
                    />
                  ))}

                  <FreeGapUnderlay
                    events={timedItems}
                    timedTasks={timedTasks}
                    recurring={recurringItems}
                    dateKey={key}
                    now={now}
                    timeZone={timeZone}
                    wakeStartHour={wakeStartHour}
                    wakeEndHour={wakeEndHour}
                  />

                  {timedItems.map((item) => (
                    <TimedEventBlock
                      key={item.id}
                      item={item}
                      dateKey={key}
                      timeZone={timeZone}
                    />
                  ))}

                  {recurringItems.map((item) => (
                    <RecurringTaskBlock
                      key={item.id}
                      item={item}
                      dateKey={key}
                      onScheduleRtask={onScheduleRtask}
                    />
                  ))}

                  {timedTasks.map((item) => (
                    <TimedTaskBlock key={item.id} item={item} dateKey={key} />
                  ))}

                  {isToday &&
                    nowMinutes >= START_HOUR * 60 &&
                    nowMinutes <= END_HOUR * 60 && (
                      <div
                        aria-hidden
                        className="absolute left-0 right-0 z-20 pointer-events-none"
                        style={{ top: nowTop }}
                      >
                        <div className="h-px bg-accent" />
                        <div className="absolute -top-[3px] left-0 h-[7px] w-[7px] rounded-full bg-accent" />
                      </div>
                    )}
                </div>
              );
            })}
          </div>
        </div>
      </div>

      <DragOverlay dropAnimation={null}>
        {activeItem ? (
          <DragPreview item={activeItem} timeZone={timeZone} />
        ) : null}
      </DragOverlay>
    </DndContext>
  );
}
