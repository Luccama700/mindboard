"use client";

// The real board on the invented mind: the desk's own Mind and Calendar panes,
// side by side on a big screen and one at a time on a phone.
//
// IT IS THE PRODUCT, NOT A PICTURE OF IT. The panes, the drag, the menus, Undo
// and room view are the desk's, imported as they are. What is not here is the
// desk around them: its tiles save layouts under the desk's own keys and push
// /v2/desk into the address, and a visitor's playing must never touch either.
//
// WHERE IT SAVES. `mind.sample` is true, so the board is kept under the
// sample's own key in this browser ("mb-v2-mind-sample") and never under a
// person's. The landing and /try share that key on purpose: what you moved on
// the landing is still moved when you open /try. Nothing is sent anywhere.
//
// Data comes in as a prop from the page, which builds it from the fixtures.

import { useState, type ReactNode } from "react";

import type { DeskScreenData } from "@/app/lib/v2/view/desk-data";
import { AppearanceTrigger } from "@/app/v2/_components/appearance-root";
import { DayProvider } from "@/app/v2/_components/day-provider";
import { MindProvider, useMind } from "@/app/v2/_components/mind/context";
import { MindPane } from "@/app/v2/_components/mind/mind-pane";
import { DAY_PANE_BODIES } from "@/app/v2/_desk/day-panes";
import { DeskDataProvider } from "@/app/v2/_desk/desk-data-provider";
import { HeadsUp } from "@/app/v2/_desk/heads-up";
import { PaneBox } from "@/app/v2/_desk/pane-box";
import { HelpButton } from "@/app/v2/_desk/tutorial/help";
import { MovesCard } from "@/app/v2/_desk/tutorial/moves-card";
import { useMoves } from "@/app/v2/_desk/tutorial/store";

import { SAMPLE_COPY } from "./copy";
import { useNarrow } from "./use-narrow";

type Half = "mind" | "calendar";

const HALVES: readonly Half[] = ["mind", "calendar"];

const CalendarBody = DAY_PANE_BODIES.calendar;

/** No pane here takes a view option. */
const NO_OPTIONS: Readonly<Record<string, string>> = Object.freeze({});

/** The one live region: what the Mind says about each move. */
function Said() {
  const { said } = useMind();
  return (
    <p className="v2-hidden" role="status">
      {said?.text ?? ""}
    </p>
  );
}

export function SampleBoard({
  data,
  basePath,
  guided = false,
  children,
}: {
  data: DeskScreenData;
  /** The page it is on: the calendar's week links point back to it. */
  basePath: string;
  /** /try: the ?, the three moves and the colours come with the board. */
  guided?: boolean;
  /** Drawn first inside the bar over the board (/try's name and links). */
  children?: ReactNode;
}) {
  // Which half a phone shows. A big screen shows both and never reads it.
  const [half, setHalf] = useState<Half>("mind");
  // The three moves are made on the Mind: asked for again from the ? while a
  // phone shows the Calendar, their first step would be about a tray that is
  // not on screen. Starting them brings the Mind back; after that a phone may
  // still switch.
  const started = useMoves().state.at !== null;
  const [wasStarted, setWasStarted] = useState(started);
  if (guided && started !== wasStarted) {
    setWasStarted(started);
    if (started) setHalf("mind");
  }

  return (
    <DeskDataProvider data={data} basePath={basePath}>
      <DayProvider key={data.today.input.date} data={data.today}>
        <MindProvider>
          <div className="front-board" data-guided={guided ? "" : undefined}>
            <div className="front-board-bar">
              {children}
              {/* Plain text here: both panes are on screen, or one tap away below. */}
              <HeadsUp where="compact" />
              {guided && (
                <div className="front-board-tools">
                  <AppearanceTrigger variant="header" />
                  <HelpButton where="compact" sample />
                </div>
              )}
              <div className="front-halves" role="group" aria-label={SAMPLE_COPY.halves}>
                {HALVES.map((name) => (
                  <button key={name} type="button" aria-pressed={half === name} onClick={() => setHalf(name)}>
                    {SAMPLE_COPY[name]}
                  </button>
                ))}
              </div>
            </div>
            <div className="front-panes" data-half={half}>
              <section className="front-pane" data-front-half="mind" aria-label={SAMPLE_COPY.mind}>
                <PaneBox paneId="mind">
                  <MindPane />
                </PaneBox>
              </section>
              <section className="front-pane" data-front-half="calendar" aria-label={SAMPLE_COPY.calendar}>
                <PaneBox paneId="calendar">
                  <CalendarBody options={NO_OPTIONS} />
                </PaneBox>
              </section>
            </div>
            {guided && <GuidedMoves half={half} />}
          </div>
          <Said />
        </MindProvider>
      </DayProvider>
    </DeskDataProvider>
  );
}

/** The three moves, worded for the pointer the visitor has. */
function GuidedMoves({ half }: { half: Half }) {
  const phone = useNarrow();
  return <MovesCard mindShown={!phone || half === "mind"} phone={phone} />;
}
