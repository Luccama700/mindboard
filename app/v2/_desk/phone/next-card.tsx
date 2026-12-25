"use client";

import { useCallback, useEffect } from "react";

import { zonedDateKey } from "@/app/lib/snapshots/zoned-time";
import type { TileSet } from "@/app/lib/v2/tiles";
import { clockLabel, dayLabel } from "@/app/lib/v2/view/format";

import { useMind } from "../../_components/mind/context";
import { useDay } from "../../_components/day-provider";
import { useDeskData } from "../desk-data-provider";
import { headsUpParts } from "../heads-up";
import { fill } from "../tutorial/copy";
import { HINT_USED_BY } from "../tutorial/moves";
import { dispatchMoves } from "../tutorial/store";
import { useNow } from "../use-now";
import { phoneSpot, type PhoneSpot } from "./destinations";
import { useHoldLinks, useOnline } from "./fit";
import { NEXT_COPY, upNext } from "./up-next";

export const OFFLINE_COPY = {
  line: "No connection. This is what was read at {time}. Old pages open once you are back online.",
} as const;

/**
 * The top of the phone: one card with the next thing, then one quiet line with
 * what waits and how fresh things are (the heads-up line's own parts, which
 * phone.css hides here so nothing is said twice). A press on the card opens the
 * day; what waits opens its pane when some layout has it.
 *
 * It says, and changes nothing: there is no Start or Done here, because the
 * desk only reads. It is never a live region: that the connection went is said
 * once, through the desk's own.
 */
export function NextCard({ set, onSpot }: { set: TileSet; onSpot(spot: PhoneSpot): void }) {
  const day = useDay();
  const data = useDeskData();
  const { say } = useMind();
  const online = useOnline();
  const { input } = day.data;
  const timeZone = input.rules.timeZone;
  const live = day.data.liveClock === true;
  const offline = fill(OFFLINE_COPY.line, { time: clockLabel(input.now, timeZone) });
  const sayOffline = useCallback(() => say?.(offline), [say, offline]);
  useEffect(() => {
    if (!online) sayOffline();
  }, [online, sayOffline]);
  useHoldLinks(online, sayOffline);

  const now = useNow(input.now, { live });
  const today = zonedDateKey(Date.parse(now), timeZone) === input.date;
  const card = upNext(day.view.stops, today ? clockLabel(now, timeZone) : null);

  const go = (spot: PhoneSpot) => {
    // Using the top of the phone is what Today's hint teaches.
    dispatchMoves({ type: "dismissHint", id: HINT_USED_BY.headsUp });
    onSpot(spot);
  };
  const daySpot = phoneSpot(set, "today", ["today"]);

  // A calendar that is not answering must not read as a free day.
  const allRead = day.data.feeds.every((feed) => feed.state === "alive" || feed.state === "late");
  const nothing = !allRead ? NEXT_COPY.nothingRead : card.now === null ? NEXT_COPY.nothing : NEXT_COPY.nothingThen;

  const about: string[] = [];
  if (card.next !== null) {
    const { away, length, leaveBy } = card.next;
    const start = away === null || away === "" ? NEXT_COPY.next : fill(NEXT_COPY.inTime, { time: away });
    about.push(length === "" ? `${start}.` : `${start}, ${fill(NEXT_COPY.forTime, { time: length })}.`);
    if (leaveBy !== null) about.push(`${leaveBy}.`);
  }

  // `approvals`, and a part that is a link to an old page, come with the line
  // that counts what waits on the approvals page; without it both are absent.
  const line = {
    clock: day.clock,
    stops: [],
    asks: day.data.openAsks.length,
    feeds: day.data.feeds,
    feedLabels: day.data.feedLabels,
    vault: data.mind === null ? null : { readAt: data.mind.vaultReadAt },
    timeZone,
    approvals: data.approvals,
  };
  const parts = headsUpParts(line).filter(
    (part) => part.key !== "clock" && part.key !== "next",
  );
  // What waits can be pressed. How fresh things are is only read: the panes it
  // names are one press away in the bottom bar.
  const isFresh = (part: { key: string }) => part.key === "vault" || part.key === "calendar";
  const waits = parts.filter((part) => !isFresh(part));
  const fresh = parts.filter(isFresh);

  const body = (
    <>
      {!today && <span className="v2-next-about">{fill(NEXT_COPY.otherDay, { day: dayLabel(input.date) })}</span>}
      {card.now !== null && (
        <span className="v2-next-about" data-part="now">
          {fill(NEXT_COPY.now, { title: card.now.title, time: card.now.until })}
        </span>
      )}
      {card.next === null ? (
        <span className="v2-next-title" data-none="">
          {nothing}
        </span>
      ) : (
        <span className="v2-next-row">
          <span className="v2-next-when">
            {card.next.at}{" "}
          </span>
          <span className="v2-next-title">{card.next.title}</span>
        </span>
      )}
      {about.length > 0 && (
        <span className="v2-next-about" data-part="about">
          {" "}
          {about.join(" ")}
        </span>
      )}
    </>
  );

  return (
    <section className="v2-next" aria-label={NEXT_COPY.label}>
      {daySpot === null ? (
        <div className="v2-next-card">{body}</div>
      ) : (
        <button type="button" className="v2-next-card" onClick={() => go(daySpot)}>
          {body}
          <span className="v2-hidden"> {NEXT_COPY.openDay}</span>
        </button>
      )}
      {!online && <p className="v2-next-offline">{offline}</p>}
      {/* Drawn with nothing in it too: the ? stands at the end of this row. */}
      <div className="v2-next-rest">
        {waits.map((part) => {
          if (part.href !== undefined) {
            return (
              <a key={part.key} href={part.href} data-part={part.key}>
                {part.text}
              </a>
            );
          }
          const spot = part.pane === null ? null : phoneSpot(set, part.pane);
          return spot === null ? (
            <span key={part.key}>{part.text}</span>
          ) : (
            <button key={part.key} type="button" data-part={part.key} onClick={() => go(spot)}>
              {part.text}
            </button>
          );
        })}
        <p className="v2-next-fresh">{fresh.map((part) => part.text).join(" ")}</p>
      </div>
    </section>
  );
}
