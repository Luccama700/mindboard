// The small board the three moves are practiced on, on a desk with the person's
// own things on it (a live account, or a copy of one).
//
// WHY NOT THEIR OWN CARDS. A first live board can hold no cards at all (no notes
// read yet) or a hundred, with the tray far below them on a phone, and a lesson
// should not file and pile somebody's real projects to make its point. So the
// moves run on a few invented things, drawn by the very same Mind, and the
// person's board is neither read nor changed.
//
// The three things the moves name (Short film, making, the idea) are the
// sample's own, by the same constants, so the words and the highlights are one
// set for both. Everything here is fictional, at fixed instants.

import { refKey } from "@/app/lib/v2/mind/parse";
import type { Card, CardRef, MindScreenData, Region } from "@/app/lib/v2/mind/types";
import { sampleInstant } from "@/app/lib/v2/fixtures/sample-base";
import { SAMPLE_BUS_IDEA, SAMPLE_MIND_REGIONS, SAMPLE_SHORT_FILM } from "@/app/lib/v2/fixtures/sample-mind";

/** Told apart by the board's store (store.ts `mindKeyFor`), so it is never saved over anybody's board. */
export type PracticeMind = MindScreenData & { practice: true };

/** The clock the practice board is drawn at: fixed, like its contents. */
export const PRACTICE_NOW = sampleInstant("10:20");

const ZINE = "Projects/Zine, issue 2.md";
const TIDES = "Topics/Tide tables.md";

const concern = (path: string): CardRef => ({ kind: "concern", path });

/** Two regions, so on a phone the whole board, tray and all, is on one screen. */
function regions(): Region[] {
  return [
    { id: SAMPLE_MIND_REGIONS.making, name: "making", private: false, col: 1, row: 1, cols: 6, collapsed: false },
    { id: SAMPLE_MIND_REGIONS.loose, name: "loose", private: false, col: 7, row: 1, cols: 6, collapsed: false },
  ];
}

function card(ref: CardRef, region: string, index = 0): Card {
  return { id: refKey(ref), ref, region, index, size: 1, placedBy: "auto" };
}

export function practiceMind(): PracticeMind {
  return {
    vaultReadAt: sampleInstant("09:12"),
    concerns: [
      {
        path: SAMPLE_SHORT_FILM,
        title: "Short film",
        role: "projects",
        touchedAt: sampleInstant("08:40"),
        nextStep: { text: "Rough cut of the second scene", on: null },
      },
      {
        path: ZINE,
        title: "Zine, issue 2",
        role: "projects",
        touchedAt: sampleInstant("08:10"),
        nextStep: { text: "Scan six pages", on: null },
      },
      {
        path: TIDES,
        title: "Tide tables",
        role: "topics",
        touchedAt: sampleInstant("07:30"),
        nextStep: { text: "Copy out April", on: null },
      },
    ],
    groups: [],
    ideas:
      SAMPLE_BUS_IDEA.kind === "idea" && SAMPLE_BUS_IDEA.path !== null
        ? [{ path: SAMPLE_BUS_IDEA.path, text: SAMPLE_BUS_IDEA.text, capturedAt: sampleInstant("08:00") }]
        : [],
    initial: {
      version: 1,
      regions: regions(),
      cards: [
        card(concern(ZINE), SAMPLE_MIND_REGIONS.making),
        card(SAMPLE_BUS_IDEA, SAMPLE_MIND_REGIONS.loose),
        // After the idea, so "press p" (pile on the next card) has a next card.
        card(concern(TIDES), SAMPLE_MIND_REGIONS.loose, 1),
      ],
      tray: [concern(SAMPLE_SHORT_FILM)],
      links: {},
      muted: [],
    },
    // Invented, so whatever the Mind refuses to save for the sample it refuses here.
    sample: true,
    practice: true,
  };
}

