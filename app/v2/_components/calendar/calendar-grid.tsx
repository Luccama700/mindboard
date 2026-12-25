"use client";

import { useLayoutEffect, useRef, type CSSProperties } from "react";

import { CALENDAR_COPY, type CalendarView } from "@/app/lib/v2/view/calendar";
import { useAppearance } from "../appearance-root";
import { useMind } from "../mind/context";
import { CalendarChipItem, calendarIdentity, focusMark } from "./calendar-chip";

/** One day track: never narrower than nothing, never widened by its content. */
const TRACK = "minmax(0, 1fr)";
/** A day the three day layout leaves out: its line stays, at no width. */
const NO_TRACK = "0px";

const yesNo = (value: boolean) => (value ? "yes" : "no");

/**
 * The week as a grid of hours: the pane's layout from 480px of its own width.
 *
 * ONE SCROLLER, ITS HEADER INSIDE IT. The weekday row and the all day row are
 * sticky at the top of the same element the hours scroll in, so they share its
 * width to the pixel and the columns line up without knowing how wide a
 * scrollbar is. The week label and the links sit above it, outside it.
 *
 * SEVEN COLUMN LINES IN BOTH GRID LAYOUTS. Every row of the grid is laid out on
 * the same tracks, handed to the stylesheet as two lists: all seven days, and
 * the near ones with the rest at no width. So an all day bar keeps the day
 * indices the view gave it in either layout, and the stylesheet only picks a
 * list. Which days are near is the view's word (`near`); a bar that touches no
 * near day is marked so the three day layout can drop it, which is read off the
 * same flags rather than measured.
 *
 * WHAT A SCREEN READER GETS is one list per day, named by the day's full label,
 * holding that day's all day events and its chips in order, and today's marked
 * as the current date. The weekday row, the all day bars and the hour labels
 * draw the same facts for the eye and are hidden from it. Each list says
 * `role="list"` out loud, because a list with its bullets styled away is no
 * longer a list to Safari's screen reader.
 */
export function CalendarGrid({
  view,
  onHourPx,
}: {
  view: CalendarView;
  /** Told the height of one drawn hour, in px, whenever it changes. */
  onHourPx?: (px: number) => void;
}) {
  const { tokens } = useAppearance();
  const { focus, planDrop } = useMind();
  const windowMinutes = view.toMinute - view.fromMinute;
  const lines = useHourHeight(view, onHourPx);
  const tracks = {
    "--v2-cal-all": view.days.map(() => TRACK).join(" "),
    "--v2-cal-near": view.days.map((day) => (day.near ? TRACK : NO_TRACK)).join(" "),
  } as CSSProperties;

  return (
    // Focusable so a keyboard can scroll it. It has no name of its own: the
    // section around it already carries the pane's, and a third copy of the
    // same name would only be announced again.
    <div className="v2-cal-grid" tabIndex={0} style={tracks}>
      <div className="v2-cal-top" aria-hidden="true">
        <div className="v2-cal-days">
          {view.days.map((day, index) => (
            <p
              key={day.date}
              className="v2-cal-day"
              data-near={yesNo(day.near)}
              data-today={day.isToday ? "" : undefined}
              style={{ gridColumn: index + 2 }}
            >
              <span>{day.weekday}</span> <b>{day.dayNumber}</b>
            </p>
          ))}
        </div>

        {view.allDayRows > 0 && (
          <div className="v2-cal-allday">
            <p
              className="v2-cal-allday-label"
              style={{ gridRow: `1 / span ${view.allDayRows}` }}
            >
              {CALENDAR_COPY.allDay}
            </p>
            {view.allDay.map((span) => (
              <p
                key={span.id}
                className="v2-cal-span"
                data-near={yesNo(
                  view.days.slice(span.firstIndex, span.lastIndex + 1).some((day) => day.near),
                )}
                data-before={span.continuesBefore ? "" : undefined}
                data-after={span.continuesAfter ? "" : undefined}
                data-focus={focusMark(focus, span.calendarId)}
                title={span.title}
                style={
                  {
                    ...calendarIdentity(span.color, tokens),
                    gridColumn: `${span.firstIndex + 2} / ${span.lastIndex + 3}`,
                    gridRow: span.row + 1,
                  } as CSSProperties
                }
              >
                {span.title}
              </p>
            ))}
          </div>
        )}
      </div>

      <div className="v2-cal-canvas" style={{ "--v2-cal-rows": view.hours.length } as CSSProperties}>
        <div className="v2-cal-gutter" aria-hidden="true">
          {view.hours.map((hour) => (
            <span key={hour.label} style={{ "--v2-cal-at": hour.top } as CSSProperties}>
              {hour.label}
            </span>
          ))}
        </div>
        <div ref={lines} className="v2-cal-lines" aria-hidden="true">
          {view.hours.map((hour) => (
            <span key={hour.label} style={{ "--v2-cal-at": hour.top } as CSSProperties} />
          ))}
        </div>

        {view.days.map((day, index) => (
          <div
            key={day.date}
            className="v2-cal-col"
            data-near={yesNo(day.near)}
            data-covered={yesNo(day.covered)}
            data-today={day.isToday ? "" : undefined}
            // Both lines, always: this column is absolutely positioned, and
            // for such a child an end line left to "auto" is the grid's edge.
            style={{ gridColumn: `${index + 2} / ${index + 3}` }}
          >
            <div
              className="v2-cal-plane"
              // Today's hours take a "Plan for" drop from the Mind (Task G):
              // the drag reads the minutes this box spans to know the slot.
              data-plan-date={day.isToday && day.covered ? day.date : undefined}
              data-plan-from={day.isToday && day.covered ? view.fromMinute : undefined}
              data-plan-to={day.isToday && day.covered ? view.toMinute : undefined}
              // Another day says why it takes no drop yet, instead of nothing.
              data-plan-later={day.isToday ? undefined : ""}
            >
              <ul
                role="list"
                aria-label={day.label}
                aria-current={day.isToday ? "date" : undefined}
              >
                {day.covered ? (
                  <>
                    {day.allDay.map((title, at) => (
                      // Titles can repeat (two calendars, one holiday), so the
                      // place in the day's list is the key.
                      <li key={`all-day-${at}`} className="v2-hidden">
                        {title} {CALENDAR_COPY.allDay}
                      </li>
                    ))}
                    {day.chips.map((chip) => (
                      // A planned block and an event can share an id.
                      <CalendarChipItem key={`${chip.kind}:${chip.id}`} chip={chip} placed />
                    ))}
                  </>
                ) : (
                  <li className="v2-cal-unknown">{CALENDAR_COPY.notCovered}</li>
                )}
              </ul>
              {planDrop?.date === day.date && windowMinutes > 0 && (
                // Where a held card would be planned, and what letting go
                // does. For the eye only: the Mind says the drop aloud.
                <p
                  className="v2-cal-drop"
                  aria-hidden="true"
                  data-refused={planDrop.refused ? "" : undefined}
                  style={
                    {
                      "--v2-cal-at": (planDrop.minute - view.fromMinute) / windowMinutes,
                      "--v2-cal-span": planDrop.minutes / windowMinutes,
                    } as CSSProperties
                  }
                >
                  {planDrop.label}
                </p>
              )}
              {day.isToday && view.nowTop !== null && (
                <p
                  className="v2-cal-now"
                  style={{ "--v2-cal-at": view.nowTop } as CSSProperties}
                >
                  <span>
                    {CALENDAR_COPY.now} <time>{view.nowLabel}</time>
                  </span>
                </p>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * THE ONE THING THE CALENDAR MEASURES: how tall an hour is drawn.
 *
 * The hour lines' box is the same box the view's fractions are fractions of (it
 * sits under the same inset as a day's plane), so its height over the window's
 * hours is the hour the chips are really drawn at. The view deals the overlap
 * columns on it (`buildCalendarView`'s `hourPx`), and decides everything else
 * itself.
 *
 * Measured before paint, then again whenever the box changes size. A box with
 * no height (the grid is display: none while the pane is an agenda, and jsdom
 * lays nothing out) reports nothing, and the view keeps dealing on the last
 * real height, or on the thinnest hour when there has been none.
 *
 * READ AS `clientHeight`, the layout height, never a bounding box: the desk
 * glides its frames with transforms, and a box read mid glide is the scaled
 * one. `clientHeight` is rounded to a whole px, so one px comes off before the
 * hour is worked out, which can only make the deal more cautious.
 */
function useHourHeight(view: CalendarView, onHourPx?: (px: number) => void) {
  const ref = useRef<HTMLDivElement>(null);
  const hours = (view.toMinute - view.fromMinute) / 60;

  useLayoutEffect(() => {
    const element = ref.current;
    if (element === null || onHourPx === undefined || !(hours > 0)) return;
    const report = () => {
      const height = element.clientHeight - 1;
      if (Number.isFinite(height) && height > 0) onHourPx(height / hours);
    };
    report();
    if (typeof ResizeObserver === "undefined") return;
    // What the observer hands over is not read: the box is read again, the
    // same way as before paint.
    const observer = new ResizeObserver(report);
    observer.observe(element);
    return () => observer.disconnect();
  }, [hours, onHourPx]);

  return ref;
}
