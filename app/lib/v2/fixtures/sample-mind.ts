// The sample mind: an invented person's projects, areas, topics and people,
// laid out on a board the way they might have arranged it, for the Mind pane
// on fixtures, the tutorial's three moves and the landing's demo.
//
// EVERYTHING HERE IS FICTIONAL. No title, name or path describes anybody. Times
// are fixed instants around the sample day (sample-base.ts), never the clock,
// so the board renders identically every time.
//
// What the tutorial needs, and where it is (PLAN.md section 6):
//   1. "Drag Short film into making": Short film waits in the tray, and
//      "making" is the projects region.
//   2. "Drop the idea on Short film to pile them": the bus timetable idea sits
//      in "loose".
//   3. "Press Undo": anything.
// Two groups carry calendars the sample day uses ("campus-sample" for the
// ceramics workshop, "shift-sample" for the print shop shift), so focusing a
// concern has blocks to keep lit. The sample day itself has lanes and no
// groups, so the groups are invented here; their next tasks are the sample
// day's own task titles.

import { refKey } from "@/app/lib/v2/mind/parse";
import type { Card, CardRef, MindScreenData, MindSet, Region } from "@/app/lib/v2/mind/types";

import { SAMPLE_DATE, sampleInstant } from "./sample-base";

/** A day before the sample day, by its date. The sample week is 13 to 19 April. */
const daysBefore = (days: number) => {
  const day = Number(SAMPLE_DATE.slice(8, 10)) - days;
  return `${SAMPLE_DATE.slice(0, 8)}${String(day).padStart(2, "0")}`;
};
const at = (clock: string, days = 0) => sampleInstant(clock, daysBefore(days));

export const SAMPLE_MIND_REGIONS = {
  making: "making",
  learning: "learning",
  home: "home",
  people: "people",
  loose: "loose",
} as const;

function sampleRegions(): Region[] {
  return [
    { id: "making", name: "making", role: "projects", private: false, col: 1, row: 1, cols: 8, collapsed: false },
    { id: "learning", name: "learning", role: "topics", private: false, col: 9, row: 1, cols: 4, collapsed: false },
    { id: "home", name: "home", role: "areas", private: false, col: 1, row: 2, cols: 8, collapsed: false },
    { id: "people", name: "people", role: "people", private: true, col: 9, row: 2, cols: 4, collapsed: true },
    { id: "loose", name: "loose", private: false, col: 1, row: 3, cols: 12, collapsed: false },
  ];
}

const concern = (path: string): CardRef => ({ kind: "concern", path });

const BUS_PATH = "Inbox/2026-04-14 bus timetable film.md";
const BUS_TEXT = "What if the film is just the bus timetable read aloud";

/** The bus timetable idea, already in the vault: the one the tutorial piles. */
export const SAMPLE_BUS_IDEA: CardRef = { kind: "idea", id: `vault:${BUS_PATH}`, text: BUS_TEXT, path: BUS_PATH };

/** The concern the tutorial's first move files, waiting in the tray. */
export const SAMPLE_SHORT_FILM = "Projects/Short film.md";

function sampleBoard(): MindSet {
  const placed: Array<[CardRef, string, Card["placedBy"]]> = [
    [concern("Projects/Zine, issue 2.md"), "making", "auto"],
    [concern("Projects/Pottery class.md"), "making", "user"],
    [concern("Projects/Portfolio site.md"), "making", "auto"],
    [concern("Topics/Field notes.md"), "learning", "auto"],
    [concern("Areas/Spanish B1.md"), "learning", "user"],
    [concern("Topics/Tide tables.md"), "learning", "auto"],
    [concern("Areas/Moving house.md"), "home", "auto"],
    [concern("Areas/Garden.md"), "home", "auto"],
    [concern("People/Mira Okafor.md"), "people", "auto"],
    [concern("People/Theo Lindqvist.md"), "people", "auto"],
    [SAMPLE_BUS_IDEA, "loose", "auto"],
    [{ kind: "group", id: "g-letters" }, "loose", "auto"],
  ];
  const counts = new Map<string, number>();
  const cards: Card[] = placed.map(([ref, region, placedBy]) => {
    const index = counts.get(region) ?? 0;
    counts.set(region, index + 1);
    return { id: refKey(ref), ref, region, index, size: 1, placedBy };
  });
  return {
    version: 1,
    regions: sampleRegions(),
    cards,
    tray: [
      concern(SAMPLE_SHORT_FILM),
      concern("Areas/Running 5k.md"),
      { kind: "idea", id: "idea-kiln", text: "Ask the studio about kiln times on weekends", path: null },
    ],
    links: {
      // Confirmed by the person.
      "Projects/Pottery class.md": "g-pottery",
      "Areas/Moving house.md": "g-move",
      "Topics/Field notes.md": "g-fieldwork",
      "Projects/Zine, issue 2.md": "g-zine",
      // Seen once, matched by name, not confirmed yet.
      [SAMPLE_SHORT_FILM]: "?g-film",
      "Areas/Running 5k.md": "?g-run",
      // The person said no.
      "Projects/Portfolio site.md": "",
    },
    muted: ["Topics/Old bookmarks.md"],
  };
}

export function sampleMind(): MindScreenData {
  return {
    vaultReadAt: sampleInstant("09:12"),
    concerns: [
      {
        path: SAMPLE_SHORT_FILM,
        title: "Short film",
        role: "projects",
        touchedAt: at("08:40"),
        nextStep: { text: "Rough cut of the second scene", on: null },
      },
      {
        path: "Projects/Zine, issue 2.md",
        title: "Zine, issue 2",
        role: "projects",
        touchedAt: at("17:30", 1),
        nextStep: { text: "Scan six pages", on: SAMPLE_DATE },
      },
      {
        path: "Projects/Pottery class.md",
        title: "Pottery class",
        role: "projects",
        touchedAt: at("19:05", 4),
        nextStep: { text: "Glaze on Thursday evening", on: daysBefore(-1) },
      },
      {
        path: "Projects/Portfolio site.md",
        title: "Portfolio site",
        role: "projects",
        touchedAt: at("11:00", 9),
        nextStep: { text: "Write the about page", on: null },
      },
      {
        path: "Topics/Field notes.md",
        title: "Field notes",
        role: "topics",
        touchedAt: at("07:50"),
        nextStep: { text: "Second draft of the middle section", on: null },
      },
      {
        path: "Areas/Spanish B1.md",
        title: "Spanish B1",
        role: "areas",
        touchedAt: at("21:10", 2),
        nextStep: { text: "Twenty minutes of listening", on: null },
      },
      {
        path: "Topics/Tide tables.md",
        title: "Tide tables",
        role: "topics",
        touchedAt: at("15:00", 6),
        nextStep: null,
      },
      {
        path: "Areas/Moving house.md",
        title: "Moving house",
        role: "areas",
        touchedAt: at("08:05"),
        nextStep: { text: "Book the van", on: SAMPLE_DATE },
      },
      {
        path: "Areas/Garden.md",
        title: "Garden",
        role: "areas",
        touchedAt: at("07:55"),
        nextStep: null,
      },
      {
        path: "Areas/Running 5k.md",
        title: "Running 5k",
        role: "areas",
        touchedAt: at("06:45"),
        nextStep: { text: "Easy twenty minutes", on: null },
      },
      {
        path: "People/Mira Okafor.md",
        title: "Mira Okafor",
        role: "people",
        touchedAt: at("12:30", 3),
        nextStep: { text: "Reply about Saturday", on: null },
      },
      {
        path: "People/Theo Lindqvist.md",
        title: "Theo Lindqvist",
        role: "people",
        touchedAt: at("18:20", 5),
        nextStep: null,
      },
      {
        path: "Topics/Bookbinding.md",
        title: "Bookbinding",
        role: "topics",
        touchedAt: at("10:00", 2),
        nextStep: { text: "Try the long stitch", on: null },
      },
      {
        path: "Topics/Old bookmarks.md",
        title: "Old bookmarks",
        role: "topics",
        touchedAt: null,
        nextStep: null,
      },
    ],
    groups: [
      {
        id: "g-film",
        name: "Short film",
        color: "#F472B6",
        openCount: 3,
        nextTask: "Cut scene three",
        calendarId: null,
      },
      {
        id: "g-zine",
        name: "Zine",
        color: "#F472B6",
        openCount: 2,
        nextTask: "Scan six pages",
        calendarId: "shift-sample",
      },
      {
        id: "g-pottery",
        name: "Pottery class",
        color: "#34D399",
        openCount: 1,
        nextTask: "Glaze the test tiles",
        nextTaskId: "t-glaze",
        calendarId: "campus-sample",
      },
      {
        id: "g-fieldwork",
        name: "Fieldwork",
        color: "#60A5FA",
        openCount: 1,
        nextTask: "Field notes writeup (second draft, one more pass on the middle section)",
        nextTaskId: "t-essay",
        calendarId: "campus-sample",
      },
      {
        id: "g-move",
        name: "Moving house",
        color: "#FBBF24",
        openCount: 4,
        nextTask: "Book the van",
        calendarId: null,
      },
      {
        id: "g-run",
        name: "Running 5k",
        color: "#34D399",
        openCount: 1,
        nextTask: "Stretch for ten minutes",
        nextTaskId: "t-stretch",
        calendarId: null,
      },
      {
        id: "g-letters",
        name: "Letters",
        color: "#A78BFA",
        openCount: 2,
        nextTask: "Reply to the two open letters",
        nextTaskId: "t-letters",
        calendarId: null,
      },
    ],
    ideas: [
      {
        path: BUS_PATH,
        text: BUS_TEXT,
        capturedAt: at("11:40", 1),
      },
      {
        path: "Inbox/2026-04-15 glaze colours.md",
        text: "Try the blue glaze over the white slip",
        capturedAt: at("09:30"),
      },
    ],
    initial: sampleBoard(),
    sample: true,
  };
}
