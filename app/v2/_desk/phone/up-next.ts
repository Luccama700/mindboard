// The one card at the top of the phone: what is next. Pure.
//
// READ FROM THE DAY'S OWN STOPS, never planned again here. The stops carry the
// state they had when the day was read; the clock has moved since, so a stop
// whose time has come is "now" and one that has ended is gone, by the clock on
// screen. A day that is not the clock's own day (tomorrow, asked for by its
// date, or yesterday's left open overnight) has no clock to go by. Room view is
// already in the stops (desk-room.tsx): a private title reads "Private" there.

import type { Stop } from "@/app/lib/v2/view/today";

import { shortLength } from "../heads-up";

export type CardStop = Pick<Stop, "title" | "start" | "end" | "state" | "leaveBy">;

export interface UpNext {
  /** What is running, when something is. */
  now: { title: string; until: string } | null;
  next: {
    title: string;
    at: string;
    /** "40 min", empty for no length. */
    length: string;
    /** "25 min" from now; null without a clock. */
    away: string | null;
    leaveBy: string | null;
  } | null;
}

export const NEXT_COPY = {
  label: "Next",
  /** The same without a clock: "Next, for 40 min." */
  next: "Next",
  now: "Now: {title}, until {time}.",
  nothing: "Nothing else planned today.",
  nothingThen: "Nothing planned after this.",
  /** The same when a part of the day could not be read: an empty day is then not known. */
  nothingRead: "Nothing else planned in what could be read.",
  /** "Next in 25 min, for 40 min." */
  inTime: "Next in {time}",
  forTime: "for {time}",
  /** The day on the card is not today. */
  otherDay: "This is {day}.",
  openDay: "Open the day",
} as const;

function minutesOf(label: string): number | null {
  const match = /^(\d{2}):(\d{2})$/.exec(label);
  return match === null ? null : Number(match[1]) * 60 + Number(match[2]);
}

/** A stop's two ends in minutes; one that ends past midnight ends after 24:00. */
function span(stop: CardStop): { start: number; end: number } | null {
  const start = minutesOf(stop.start);
  const end = minutesOf(stop.end);
  if (start === null || end === null) return null;
  return { start, end: end < start ? end + 24 * 60 : end };
}

/** What is on and what comes next, by this clock ("HH:MM"), or by the states alone when it is null. */
export function upNext(stops: readonly CardStop[], clock: string | null): UpNext {
  const at = clock === null ? null : minutesOf(clock);
  const open = stops.filter((stop) => stop.state !== "done" && stop.state !== "skipped" && stop.state !== "past");
  const running = open.find((stop) => {
    const when = span(stop);
    if (at === null || when === null) return stop.state === "now";
    return (stop.state === "now" || when.start <= at) && at < when.end;
  });
  const next = open.find((stop) => {
    if (stop === running) return false;
    const when = span(stop);
    return at === null || when === null ? stop.state !== "now" : when.start > at;
  });
  const when = next === undefined ? null : span(next);
  return {
    now: running === undefined ? null : { title: running.title, until: running.end },
    next:
      next === undefined
        ? null
        : {
            title: next.title,
            at: next.start,
            length: when === null ? "" : shortLength(when.end - when.start),
            away: when === null || at === null ? null : shortLength(when.start - at),
            leaveBy: next.leaveBy,
          },
  };
}
