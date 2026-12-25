"use client";

import type { PaneId } from "@/app/lib/v2/tiles";
import type { FeedStatus, Instant } from "@/app/lib/v2/types";
import { clockLabel } from "@/app/lib/v2/view/format";
import { OLD_PAGE } from "@/app/lib/v2/view/old-pages";
import type { Stop } from "@/app/lib/v2/view/today";

import { useDay } from "../_components/day-provider";
import { useDeskData } from "./desk-data-provider";
import { HEADS_UP_COPY, fill } from "./tutorial/copy";
import { HINT_USED_BY } from "./tutorial/moves";
import { dispatchMoves } from "./tutorial/store";

// The heads-up line (PLAN.md section 4.1): one sentence across the top saying
// what time it is, the next thing, what waits on you, and how fresh the vault
// and the calendar are. "10:20. Next: studio call at 15:00, 40 min. 2 things
// wait on you. Vault read 09:12."
//
// BUILT FROM THE PANES' OWN LINES, never worked out again here: the clock and
// the next stop are the day's (useDay), the asks are the day's open asks, the
// vault's time is the Mind's data, and the calendar's is its feed's last good
// read. Each part names the pane it comes from and is a button to it, when
// anything here can take the person there; otherwise it is plain text.
//
// NEVER A LIVE REGION, AND IT MOVES NOTHING. It changes with the clock, and a
// line read aloud every minute would drown the desk's one live region.
//
// ROOM VIEW is the day's own: a private thing already reads "Private" in the day
// the line is handed (desk-room.tsx), so the line and the calendar say the same.

/**
 * Where the workspace draws the line on a big screen: an empty slot at the top
 * of the rail, filled through a portal (workspace.tsx), so the line reads the
 * Mind's room view from the provider the workspace mounts.
 */
export const HEADS_UP_SLOT = "v2-headsup-slot";

export interface HeadsUpPart {
  key: "clock" | "next" | "asks" | "approvals" | "vault" | "calendar";
  text: string;
  /** The pane this part comes from. Null for the clock. */
  pane: PaneId | null;
  /** The old page this part opens, for the one thing the desk has no pane for: a plain link. */
  href?: string;
}

export interface HeadsUpInput {
  clock: string;
  stops: readonly Stop[];
  asks: number;
  /** Writes waiting for a tap on /approvals. Null or absent when nothing can say. */
  approvals?: number | null;
  feeds: readonly FeedStatus[];
  feedLabels: Readonly<Record<string, string>>;
  /** Null when the source cannot read the vault at all: the part is left out. */
  vault: { readAt: Instant | null } | null;
  timeZone: string;
}

function minutesOf(clock: string): number | null {
  const match = /^(\d{2}):(\d{2})$/.exec(clock);
  return match === null ? null : Number(match[1]) * 60 + Number(match[2]);
}

/** A length as the line says it, short: "40 min", "1 h", "1 h 10 min". Empty for none. */
export function shortLength(minutes: number): string {
  const whole = Math.round(minutes);
  if (whole <= 0) return "";
  const hours = Math.floor(whole / 60);
  const rest = whole % 60;
  if (hours === 0) return `${rest} min`;
  return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
}

/** The calendar's feed: the one its source labels Calendar, else one named after it. */
function calendarFeed(feeds: readonly FeedStatus[], labels: Readonly<Record<string, string>>): FeedStatus | null {
  return (
    feeds.find((feed) => labels[feed.feed] === "Calendar") ??
    feeds.find((feed) => /calendar/i.test(feed.feed)) ??
    null
  );
}

/** The parts of the line, in the order they are read. Pure. */
export function headsUpParts(input: HeadsUpInput): HeadsUpPart[] {
  const parts: HeadsUpPart[] = [{ key: "clock", text: `${input.clock}.`, pane: null }];

  const next = input.stops.find((stop) => stop.state === "next");
  if (next === undefined) {
    parts.push({ key: "next", text: HEADS_UP_COPY.nothingNext, pane: "today" });
  } else {
    const { title } = next;
    const from = minutesOf(next.start);
    const to = minutesOf(next.end);
    const length = from === null || to === null ? "" : shortLength(to - from);
    const what =
      length === ""
        ? fill(HEADS_UP_COPY.nextAt, { title, time: next.start })
        : fill(HEADS_UP_COPY.nextLong, { title, time: next.start, length });
    parts.push({ key: "next", text: `${HEADS_UP_COPY.next} ${what}.`, pane: "today" });
  }

  if (input.asks > 0) {
    parts.push({
      key: "asks",
      text: input.asks === 1 ? HEADS_UP_COPY.waitOne : fill(HEADS_UP_COPY.waitMany, { n: input.asks }),
      pane: "status",
    });
  }

  if (input.approvals != null && input.approvals > 0) {
    parts.push({
      key: "approvals",
      text:
        input.approvals === 1
          ? HEADS_UP_COPY.approveOne
          : fill(HEADS_UP_COPY.approveMany, { n: input.approvals }),
      pane: null,
      href: OLD_PAGE.approvals.href,
    });
  }

  if (input.vault !== null) {
    parts.push({
      key: "vault",
      text:
        input.vault.readAt === null
          ? HEADS_UP_COPY.vaultNever
          : fill(HEADS_UP_COPY.vaultRead, { time: clockLabel(input.vault.readAt, input.timeZone) }),
      pane: "mind",
    });
  }

  const feed = calendarFeed(input.feeds, input.feedLabels);
  if (feed !== null) {
    const time = feed.lastGoodAt === null ? null : clockLabel(feed.lastGoodAt, input.timeZone);
    parts.push({
      key: "calendar",
      text:
        time === null
          ? HEADS_UP_COPY.calendarNever
          : fill(feed.state === "alive" ? HEADS_UP_COPY.calendarRead : HEADS_UP_COPY.calendarLate, { time }),
      pane: "calendar",
    });
  }
  return parts;
}

/** The whole line as one sentence, as it reads. */
export function headsUpLine(parts: readonly HeadsUpPart[]): string {
  return parts.map((part) => part.text).join(" ");
}

/** How a part reaches its pane, worked out by whoever draws the line (workspace.tsx). */
export interface PaneGo {
  /** Whether anything can take the person to this pane here; a part that cannot is plain text. */
  can(pane: PaneId): boolean;
  to(pane: PaneId, pressed: HTMLElement): void;
}

/**
 * The line's two halves: what is now and next, then what waits and how fresh
 * things are. One sentence still, read in this order; on a phone each half is
 * one short line (section 4.1).
 */
const NOW_PARTS: readonly HeadsUpPart["key"][] = ["clock", "next"];
const REST_PARTS: readonly HeadsUpPart["key"][] = ["asks", "approvals", "vault", "calendar"];

/** A line drawn on its own (a test) reaches nothing: every part is text. */
const GO_NOWHERE: PaneGo = { can: () => false, to: () => {} };

/**
 * The line, for one place: the top of the rail on a big screen, above the
 * workspace on a phone (tutorial.css shows the one for the class on screen).
 */
export function HeadsUp({ where, go = GO_NOWHERE }: { where: "rail" | "compact"; go?: PaneGo }) {
  const day = useDay();
  const data = useDeskData();
  const parts = headsUpParts({
    clock: day.clock,
    stops: day.view.stops,
    asks: day.data.openAsks.length,
    approvals: data.approvals,
    feeds: day.data.feeds,
    feedLabels: day.data.feedLabels,
    // Notes nobody connected are not late: the Mind offers to connect them.
    vault: data.mind === null || data.mind.vault === "not-connected" ? null : { readAt: data.mind.vaultReadAt },
    timeZone: day.data.input.rules.timeZone,
  });
  return (
    <section className={`v2-headsup v2-headsup-${where}`} aria-label={HEADS_UP_COPY.label}>
      <p className="v2-headsup-line">
        {[NOW_PARTS, REST_PARTS].map((keys, row) => (
          <span key={row} className="v2-headsup-row" data-row={row === 0 ? "now" : "rest"}>
            {parts
              .filter((part) => keys.includes(part.key))
              .map((part, index) => (
                <span key={part.key} className="v2-headsup-part" data-part={part.key}>
                  {(index > 0 || row > 0) && " "}
                  {part.href !== undefined ? (
                    // The old page keeps the tap that approves: the line only leads there.
                    <a className="v2-headsup-go" href={part.href}>
                      {part.text}
                    </a>
                  ) : part.pane === null ? (
                    <span className="v2-headsup-clock">{part.text}</span>
                  ) : go.can(part.pane) ? (
                    <button
                      type="button"
                      className="v2-headsup-go"
                      onClick={(event) => {
                        // Using the line is what Today's hint teaches.
                        dispatchMoves({
                          type: "dismissHint",
                          id: HINT_USED_BY.headsUp,
                        });
                        go.to(part.pane as PaneId, event.currentTarget);
                      }}
                    >
                      {part.text}
                    </button>
                  ) : (
                    <span className="v2-headsup-text">{part.text}</span>
                  )}
                </span>
              ))}
          </span>
        ))}
      </p>
    </section>
  );
}
