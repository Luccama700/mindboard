"use client";

import { useState } from "react";

import { dayLabel, minutesLabel } from "@/app/lib/v2/view/format";
import { ROUTINES_COPY, type RoutineRow, type RoutinesScreenData } from "@/app/lib/v2/view/routines";
import { splitTitle, type Titled } from "@/app/lib/v2/view/today";
import { ListRow } from "./list-row";

/** The quiet line's right end: when, how long, and what became of it. */
function metaOf(row: RoutineRow): string {
  const parts = [
    row.next === null ? null : ROUTINES_COPY.next.replace("{day}", dayLabel(row.next)),
    row.time,
    row.minutes === null ? null : minutesLabel(row.minutes),
    row.onCalendar ? ROUTINES_COPY.onCalendar : null,
    row.done ? ROUTINES_COPY.done : null,
  ];
  return parts.filter((part) => part !== null && part !== "").join(", ");
}

/**
 * The title as every other row shows it, with the schedule under it. The words
 * a title keeps in brackets come after the schedule: a phone has no hover to
 * find them in.
 */
function entryOf(row: RoutineRow): Titled {
  const split = splitTitle(row.title);
  return { ...split, detail: split.detail === null ? row.schedule : `${row.schedule}. ${split.detail}` };
}

function Rows({ rows }: { rows: readonly RoutineRow[] }) {
  return (
    <div className="v2-list-rows">
      {rows.map((row) => (
        <div key={`${row.id} ${row.time ?? ""}`} className="v2-routine" data-done={row.done || undefined}>
          <ListRow
            entry={entryOf(row)}
            identity={row.tag}
            meta={metaOf(row)}
          />
        </div>
      ))}
    </div>
  );
}

/**
 * The routines of the planned day, under the day itself, and the others behind
 * one press. NOTHING ON A ROW PRESSES: ticking one off is a write, which the
 * desk does not make. The pane's own foot links to the old page, which does.
 *
 * An account with no routines at all gets no section.
 */
export function RoutinesList({
  routines,
  headingLevel = 2,
}: {
  routines: RoutinesScreenData;
  headingLevel?: 2 | 3;
}) {
  const Heading = headingLevel === 3 ? "h3" : "h2";
  const [others, setOthers] = useState(false);
  const { today, later } = routines;
  if (today.length === 0 && later.length === 0) return null;

  return (
    <section className="v2-side-block v2-list v2-routines" aria-labelledby="v2-routines">
      <Heading className="v2-sub" id="v2-routines">
        {ROUTINES_COPY.heading}
      </Heading>
      {today.length === 0 ? <p className="v2-side-line">{ROUTINES_COPY.none}</p> : <Rows rows={today} />}
      {later.length > 0 && (
        <button type="button" className="v2-more" aria-expanded={others} onClick={() => setOthers((was) => !was)}>
          {others ? ROUTINES_COPY.less : ROUTINES_COPY.more.replace("{n}", String(later.length))}
        </button>
      )}
      {others && <Rows rows={later} />}
    </section>
  );
}
