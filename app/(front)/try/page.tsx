// /try: the sample board, for anybody, with no account.
//
// FIXTURES ONLY. It imports the sample directly and never app/lib/v2/source.ts,
// which also knows how to read a real account's folder. The walk in
// __tests__/front-import-graph.test.ts holds this page, and all it imports, to
// that. The one thing a request changes is `week`, which picks between the
// sample's own two weeks.

import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { MIND_LANDING_PATH, TRY_PATH } from "@/app/lib/front-page";
import { sampleDesk } from "@/app/lib/v2/fixtures/sample-desk";

import { LANDING_COPY, SAMPLE_COPY, TRY_COPY } from "../_components/copy";
import { SampleBoard } from "../_components/sample-board";
import { oneWeek, type Search } from "../_components/week-param";

export const metadata: Metadata = {
  title: TRY_COPY.title,
};

async function Board({ searchParams }: { searchParams: Promise<Search> }) {
  return (
    <SampleBoard data={sampleDesk(oneWeek(await searchParams))} basePath={TRY_PATH} guided>
      <div className="front-try-head">
        <Link className="front-brand" href={MIND_LANDING_PATH}>
          {LANDING_COPY.brand}
        </Link>
        <h1 className="front-try-name">{TRY_COPY.heading}</h1>
        <Link className="front-link" href="/login">
          {TRY_COPY.signIn}
        </Link>
      </div>
    </SampleBoard>
  );
}

// Only the board waits for the address, so the old app's grey loading screen
// (app/loading.tsx) is never drawn in front of it.
export default function TryPage({ searchParams }: { searchParams: Promise<Search> }) {
  return (
    <main className="front-try">
      <Suspense fallback={<div className="front-board" />}>
        <Board searchParams={searchParams} />
      </Suspense>
      <p className="front-notice">{SAMPLE_COPY.notice}</p>
    </main>
  );
}
