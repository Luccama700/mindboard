// The new landing (PLAN.md section 5), at its own address until the owner says yes
// to changing the public front page. app/lib/front-page.ts is the one switch:
// it decides both what "/" does and whether search engines may list this page.
//
// The heading, the promise and both buttons are in the first HTML, with no
// animation in front of them: ONLY THE BOARD waits for the address's `week`. A
// page that waits as a whole is drawn as the old app's grey loading screen
// first (app/loading.tsx is above it). The board under them is the real one, on the
// sample, and like /try it reads nothing else.

import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { FRONT_PAGE, MIND_LANDING_PATH, TRY_PATH, landingRobots } from "@/app/lib/front-page";
import { sampleDesk } from "@/app/lib/v2/fixtures/sample-desk";
import { AppearanceTrigger } from "@/app/v2/_components/appearance-root";

import { LANDING_COPY, SAMPLE_COPY } from "../_components/copy";
import { SampleBoard } from "../_components/sample-board";
import { oneWeek, type Search } from "../_components/week-param";

export const metadata: Metadata = {
  title: LANDING_COPY.title,
  description: LANDING_COPY.lede,
  robots: landingRobots(FRONT_PAGE),
};

function Ways({ signIn }: { signIn: string }) {
  return (
    <p className="front-ways">
      <Link className="front-button front-button-main" href={TRY_PATH}>
        {LANDING_COPY.tryIt}
      </Link>
      <Link className="front-button" href="/login">
        {signIn}
      </Link>
    </p>
  );
}

async function Board({ searchParams }: { searchParams: Promise<Search> }) {
  return <SampleBoard data={sampleDesk(oneWeek(await searchParams))} basePath={MIND_LANDING_PATH} />;
}

export default function WelcomePage({ searchParams }: { searchParams: Promise<Search> }) {
  return (
    <div className="front-page">
      <nav className="front-nav" aria-label={LANDING_COPY.brand}>
        <span className="front-brand">{LANDING_COPY.brand}</span>
        <span className="front-nav-end">
          <AppearanceTrigger variant="header" />
          <Link className="front-link" href="/login">
            {LANDING_COPY.signIn}
          </Link>
        </span>
      </nav>
      <main>
        <header className="front-hero">
          <h1>{LANDING_COPY.heading}</h1>
          <p className="front-lede">{LANDING_COPY.lede}</p>
          <Ways signIn={LANDING_COPY.signInGoogle} />
        </header>
        <section className="front-demo" aria-label={SAMPLE_COPY.board}>
          <Suspense fallback={<div className="front-board front-board-wait" />}>
            <Board searchParams={searchParams} />
          </Suspense>
          <p className="front-notice">{SAMPLE_COPY.notice}</p>
        </section>
        {LANDING_COPY.points.map((point) => (
          <section key={point.id} className="front-point">
            <h2>{point.head}</h2>
            <div>
              <p>{point.body}</p>
              {point.aside !== undefined && (
                <p className="front-aside">
                  {point.aside.text}{" "}
                  <a href={point.aside.href} rel="noreferrer">
                    {point.aside.link}
                  </a>
                </p>
              )}
            </div>
          </section>
        ))}
        <section className="front-close">
          <h2>{LANDING_COPY.closing}</h2>
          <Ways signIn={LANDING_COPY.signIn} />
        </section>
      </main>
      <footer className="front-foot">
        <p>{LANDING_COPY.madeBy}</p>
        <p>{LANDING_COPY.yourData}</p>
      </footer>
    </div>
  );
}
