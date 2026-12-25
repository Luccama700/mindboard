"use client";

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";

import { planReference } from "@/app/lib/v2/plan/day";
import { planDay } from "@/app/lib/v2/plan/planner";
import {
  PLAN_FOR_COPY,
  minuteLabel,
  plannedEvent,
  withPlanFors,
  type PlanFor,
} from "@/app/lib/v2/plan/plan-for";
import type { PlannedBlock } from "@/app/lib/v2/view/calendar";
import { clockLabel } from "@/app/lib/v2/view/format";
import { useNow } from "../_desk/use-now";
import {
  actionLine,
  buildTodayView,
  workedTaskIds,
  type TodayView,
} from "@/app/lib/v2/view/today";
// Type only, so none of the source that built this day (and none of the schema
// it parsed its rules with) reaches the browser bundle: the server builds the
// data and hands the plain shape down.
import type { TodayScreenData } from "@/app/lib/v2/view/screen-data";
import type { Block, Energy, PlanOutput } from "@/app/lib/v2/types";

interface DayState {
  /** What the user has said. null until they say. */
  energy: Energy | null;
  plan: PlanOutput;
  /**
   * How many replans deep we are. It is what lets a block that moves twice
   * flash twice: a CSS animation does not restart on its own, so the number
   * keys the node that carries it.
   */
  revision: number;
  /**
   * How many of those replans came from a press that unmounted its own button.
   * The lit card takes focus when this changes, and only then, so answering the
   * energy question does not drag focus off the control being used.
   */
  focusToken: number;
  /** What just happened, for the status line. null falls back to the energy. */
  said: string | null;
  /** Tasks planned for a slot on this page by a drop from the Mind. Never saved. */
  planFors: PlanFor[];
}

/** Everything a part of the day reads: the plan on screen, its view, and the four presses. */
export interface DayValue {
  /** What the page handed the provider, as it stands now. */
  data: TodayScreenData;
  view: TodayView;
  /** The source's clock, as HH:MM in the user's zone. */
  clock: string;
  /** What the user has said. null until they say. */
  energy: Energy | null;
  /** What the last press did, for the status line. null falls back to the energy's label. */
  said: string | null;
  revision: number;
  focusToken: number;
  /** Block ids the planner gave a new time in the replan that just happened. */
  movedIds: ReadonlySet<string>;
  /** What the calendar draws as planned. */
  planned: readonly PlannedBlock[];
  /** The plan on screen, for panes that read the planner's own numbers. */
  plan: PlanOutput;
  /**
   * The tasks WORKED on the day on screen: every task that has a block of any
   * kind in state "done" in this plan (`workedTaskIds`). A done block served its
   * task for the day; a done touch block ("open it and read it") or a session
   * says nothing about whether the task itself is over, so nothing here says so.
   */
  workedIds: ReadonlySet<string>;
  onStart(blockId: string): void;
  onDone(blockId: string): void;
  onSkip(blockId: string): void;
  onEnergy(energy: Energy): void;
  /**
   * Plan a task for a slot, on this page only (a "Plan for" drop from the
   * Mind, Task G): the planner runs again with the task as a fixed event and
   * not as a candidate. Answers what to say, or null when the day does not
   * offer that task. Absent where nothing can be planned this way.
   */
  onPlanFor?(plan: PlanFor): string | null;
  /** Whether a task is on this day's list to be planned. */
  canPlan?(taskId: string): boolean;
  /** Take a plan made on this page back: the task is a candidate again. False when none was planned. */
  onUnplan?(taskId: string): boolean;
}

const DayContext = createContext<DayValue | null>(null);

/**
 * The day, on whatever built the data it was handed, for every part of the
 * screen that shows it: Today's own columns, and each pane of the day on the
 * desk.
 *
 * THE PLANNER IS THE ONE RUNNING HERE. Start, Done, Not today and the energy
 * options do not edit the screen: they set a block's state (or the energy) and
 * call `planDay` again with the current blocks as `existing`, exactly as the
 * server will. So the day a reviewer sees after pressing something is what the
 * real planner decided, replan rules and all: a block whose moment has passed is
 * held, a skipped task leaves the ranking and lets the next one in, and a stop
 * that moved animates to its new place.
 *
 * The PLANNER'S `now` never moves: it is whatever instant the source put in the
 * input, which is what makes the first render deterministic (the server and the
 * browser plan the same day) and a screenshot reproducible. Only the `clock`
 * label runs, through `useNow` (always on a source whose data says
 * `liveClock`, on the sample only under `?now=live`), so the
 * "you are here" time agrees with the calendar's now line. Where the marker
 * sits is still the plan's word, and a tick never replans.
 *
 * ONE DAY PER MOUNT. The state is seeded once, from the first `data`. Whoever
 * renders the provider keys it on `data.input.date`, so it always plans the day
 * the header names: new data for the same day (a week link's other calendar)
 * re-renders with every press kept, and another planned day starts again.
 *
 * A LATER READING OF THE SAME DAY IS PLANNED AGAIN. A source with a real clock
 * hands over a new `input.now` when it is read again, and by then a task may be
 * gone and an event moved. The day is then planned from the new reading, around
 * what was started, done or skipped here. The sample's clock never moves,
 * so it never happens there.
 *
 * NO LIVE REGION HERE. The page that mounts the provider owns the one
 * `role="status"`; a provider or a pane that held its own would make two.
 */
export function DayProvider({ data, children }: { data: TodayScreenData; children: ReactNode }) {
  const { input } = data;

  const [state, setState] = useState<DayState>(() => ({
    energy: input.energy,
    plan: planDay(input),
    revision: 0,
    focusToken: 0,
    said: null,
    planFors: [],
  }));

  const replan = useCallback(
    (energy: Energy | null, existing: Block[], planFors: readonly PlanFor[]): PlanOutput =>
      planDay(withPlanFors({ ...input, energy, existing }, planFors)),
    [input],
  );

  const [readAt, setReadAt] = useState(input.now);
  if (readAt !== input.now) {
    setReadAt(input.now);
    setState((prev) => {
      const pressed = prev.plan.blocks.filter((block) => block.state !== "planned");
      const known = new Set(pressed.map((block) => block.id));
      const existing = [...input.existing.filter((block) => !known.has(block.id)), ...pressed];
      return { ...prev, plan: replan(prev.energy, existing, prev.planFors) };
    });
  }

  /**
   * The instant "past its date" is judged from: the later of the clock and the
   * start of the planned day's window.
   *
   * It is the planner's own reference, taken from the one function both call
   * the screen has to use the same one. Before wake the two differ: at 05:00 the
   * planner already ranks an item due at 06:00 as overdue, and a screen reading
   * the clock put that item in "Did not fit today" while its lane line said
   * "next". The same split appeared for a day being viewed ahead of time.
   */
  const reference = useMemo(
    () => planReference(input.now, input.date, input.rules).instant,
    [input.now, input.date, input.rules],
  );

  const viewFor = useCallback(
    (energy: Energy | null, plan: PlanOutput, planFors: readonly PlanFor[]) => {
      const planned = withPlanFors(input, planFors);
      return buildTodayView({
        date: input.date,
        now: input.now,
        reference,
        timeZone: input.rules.timeZone,
        plan,
        fixed: planned.fixed,
        lanes: data.lanes,
        candidates: planned.candidates,
        placed: data.placed,
        feeds: data.feeds,
        feedLabels: data.feedLabels,
        openAsks: data.openAsks,
        tags: data.tags,
        notice: data.notice,
        energy,
      });
    },
    [input, data, reference],
  );

  // The status line is composed here rather than in the render, because it is
  // about a transition: what the press did, and what the planner lit instead.
  // Both titles are read off the view, so they are the words on the screen
  // rather than the planner's raw ones.
  const setBlockState = useCallback(
    (blockId: string, next: "started" | "done" | "skipped") => {
      setState((prev) => {
        const existing = prev.plan.blocks.map((block) =>
          block.id === blockId ? { ...block, state: next } : block,
        );
        const plan = replan(prev.energy, existing, prev.planFors);
        const after = viewFor(prev.energy, plan, prev.planFors);
        const pressed = after.stops.find((stop) => stop.id === blockId);
        const lit = after.stops.find((stop) => stop.id === after.litStopId);
        return {
          energy: prev.energy,
          plan,
          revision: prev.revision + 1,
          focusToken: prev.focusToken + 1,
          said:
            pressed === undefined
              ? null
              : actionLine(next, pressed.title, lit?.title ?? null),
          planFors: prev.planFors,
        };
      });
    },
    [replan, viewFor],
  );

  const onStart = useCallback(
    (blockId: string) => setBlockState(blockId, "started"),
    [setBlockState],
  );
  const onDone = useCallback(
    (blockId: string) => setBlockState(blockId, "done"),
    [setBlockState],
  );
  const onSkip = useCallback(
    (blockId: string) => setBlockState(blockId, "skipped"),
    [setBlockState],
  );
  // The energy buttons are not unmounted by their own press, so focus stays
  // where the user put it and the token does not move. The status line falls
  // back to the energy label, which is the confirmation for this press.
  const onEnergy = useCallback(
    (energy: Energy) =>
      setState((prev) => ({
        energy,
        plan: replan(energy, prev.plan.blocks, prev.planFors),
        revision: prev.revision + 1,
        focusToken: prev.focusToken,
        said: null,
        planFors: prev.planFors,
      })),
    [replan],
  );

  // A task already started, done or skipped today keeps that block, so it is
  // not offered again: planned twice, it would be on the day twice.
  const canPlan = useCallback(
    (taskId: string) =>
      input.candidates.some((candidate) => candidate.id === taskId) &&
      !state.plan.blocks.some((block) => block.taskId === taskId && block.state !== "planned"),
    [input.candidates, state.plan.blocks],
  );

  // A drop from the Mind. The sentence is worked out from the drop itself, so
  // it can be answered at once; the replan runs in the state update.
  const onPlanFor = useCallback(
    (plan: PlanFor): string | null => {
      if (!canPlan(plan.taskId)) return null;
      const line = PLAN_FOR_COPY.done(plan.title, minuteLabel(plan.minute), plan.minutes);
      setState((prev) => {
        const planFors = [...prev.planFors.filter((old) => old.taskId !== plan.taskId), plan];
        return {
          energy: prev.energy,
          plan: replan(prev.energy, prev.plan.blocks, planFors),
          revision: prev.revision + 1,
          focusToken: prev.focusToken,
          said: line,
          planFors,
        };
      });
      return line;
    },
    [canPlan, replan],
  );

  const onUnplan = useCallback(
    (taskId: string): boolean => {
      if (!state.planFors.some((old) => old.taskId === taskId)) return false;
      setState((prev) => {
        const planFors = prev.planFors.filter((old) => old.taskId !== taskId);
        return {
          energy: prev.energy,
          plan: replan(prev.energy, prev.plan.blocks, planFors),
          revision: prev.revision + 1,
          focusToken: prev.focusToken,
          said: null,
          planFors,
        };
      });
      return true;
    },
    [state.planFors, replan],
  );

  const movedIds = useMemo(
    () => new Set(state.plan.moved.map((entry) => entry.blockId)),
    [state.plan.moved],
  );

  // Derived from the plan in the render, never kept beside it, so the set
  // changes in the same render as the press on Done. The one definition lives
  // in the view module, where the Quests panes read the same set from.
  const workedIds = useMemo(() => workedTaskIds(state.plan), [state.plan]);

  const view = useMemo(
    () => viewFor(state.energy, state.plan, state.planFors),
    [viewFor, state.energy, state.plan, state.planFors],
  );

  // What the calendar draws as planned: the blocks of the plan on screen that
  // are not done or skipped, under the titles the line shows for them. Derived
  // in the render, never kept, so a press or an energy answer moves the chips
  // in the same render that moves the line. The instants come from the plan and
  // the words from the view, because the view is what names a block.
  const planned = useMemo<PlannedBlock[]>(() => {
    const titles = new Map(
      view.stops
        .filter((stop) => stop.source === "block")
        .map((stop) => [stop.id, stop.title] as const),
    );
    const blocks = state.plan.blocks
      .filter((block) => block.state !== "done" && block.state !== "skipped")
      .map((block) => ({
        id: block.id,
        // Never reached: buildTodayView makes a stop for every block of this
        // same plan. It is here because Map.get cannot say so to the types.
        title: titles.get(block.id) ?? block.title,
        start: block.start,
        end: block.end,
        taskId: block.taskId,
      }));
    // A task planned from the Mind is a fixed event of the day, not a block of
    // the plan, and it is on no calendar: it is drawn as planned, once.
    const dropped = state.planFors
      .filter((plan) => canPlan(plan.taskId))
      .map((plan) => {
        const event = plannedEvent(plan, input.rules.timeZone);
        return { id: event.id, title: plan.title, start: event.start, end: event.end, taskId: plan.taskId };
      });
    return [...blocks, ...dropped];
  }, [state.plan.blocks, state.planFors, view.stops, canPlan, input.rules.timeZone]);

  const shownNow = useNow(input.now, { live: data.liveClock === true });
  const clock = clockLabel(shownNow, input.rules.timeZone);

  const value = useMemo<DayValue>(
    () => ({
      data,
      view,
      clock,
      energy: state.energy,
      said: state.said,
      revision: state.revision,
      focusToken: state.focusToken,
      movedIds,
      planned,
      plan: state.plan,
      workedIds,
      onStart,
      onDone,
      onSkip,
      onEnergy,
      onPlanFor,
      canPlan,
      onUnplan,
    }),
    [data, view, clock, state, movedIds, planned, workedIds, onStart, onDone, onSkip, onEnergy, onPlanFor, canPlan, onUnplan],
  );

  return <DayContext.Provider value={value}>{children}</DayContext.Provider>;
}

/** Hands on a day somebody above changed what it says of (room view, desk-room.tsx). */
export function DayShown({ value, children }: { value: DayValue; children: ReactNode }) {
  return <DayContext.Provider value={value}>{children}</DayContext.Provider>;
}

/** The day, or null outside a DayProvider (the Mind drawn alone in the gallery or a test). */
export function useDayMaybe(): DayValue | null {
  return useContext(DayContext);
}

/** The day this part of the screen sits in. Throws when there is no provider above it. */
export function useDay(): DayValue {
  const day = useContext(DayContext);
  if (day === null) {
    throw new Error(
      "useDay was called outside a DayProvider: a part of the day has to be rendered inside one.",
    );
  }
  return day;
}
