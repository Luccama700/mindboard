"use client";

import { useDay } from "../../_components/day-provider";
import { useDeskData } from "../desk-data-provider";
import { headsUpParts } from "../heads-up";
import { ZoneNote } from "../zone-note";

export const ABOUT_COPY = { head: "About this desk" } as const;

/**
 * What the desk says about itself, under More: how fresh the notes and the
 * calendar are, what is not saved, and which clock it is on. On a big screen
 * the rail says it. On a phone it used to stand over the pane all the time.
 */
export function DeskAbout() {
  const day = useDay();
  const data = useDeskData();
  const fresh = headsUpParts({
    clock: day.clock,
    stops: [],
    asks: 0,
    approvals: null,
    feeds: day.data.feeds,
    feedLabels: day.data.feedLabels,
    // Notes nobody connected are not late: the Mind offers to connect them.
    vault: data.mind === null || data.mind.vault === "not-connected" ? null : { readAt: data.mind.vaultReadAt },
    timeZone: day.data.input.rules.timeZone,
  })
    .filter((part) => part.key === "vault" || part.key === "calendar")
    .map((part) => part.text)
    .join(" ");
  const { notice, liveClock } = data.today;
  return (
    <div className="v2-phone-about">
      <h2>{ABOUT_COPY.head}</h2>
      {liveClock === true && notice !== null && <p>{notice}</p>}
      {fresh !== "" && <p>{fresh}</p>}
      <ZoneNote />
    </div>
  );
}
