// Stage 1a's spine: the Mind pane is in the catalog and on the desk's data. Its
// layout came on in Task G (stage 1b): first on the rail and where a new desk
// opens, and a desk saved before gains it without losing anything else.
//
// Two fixtures, both invented:
//   fixtures/v2-desk-mind-shape.json                a desk in the shape the Mind
//                                                   brings (a mind layout, mind
//                                                   panes in trees, 8 layouts of
//                                                   the user's)
//   fixtures/v2-desk-mind-shape.parsed-by-5940a9a   what main's unmodified parser
//                                                   (5940a9a) made of it, recorded
//                                                   once in the baseline task and
//                                                   never rewritten here
//
// The second is the rollback case: if stage 1 is ever reverted, old code reads
// a store new code wrote. The record pins exactly what is lost then, so it can
// be weighed, and it doubles as a v1 desk from current code for the forward
// direction.

import { readFileSync } from "node:fs";
import path from "node:path";

import { act, cleanup, render } from "@testing-library/react";
import { createElement, type ReactNode } from "react";
import { afterEach, describe, expect, test } from "vitest";

import { sampleDesk } from "@/app/lib/v2/fixtures/sample-desk";
import {
  BUILT_IN_LAYOUTS,
  EMPTY_TILE_SET,
  MAX_LAYOUTS,
  MIND_LAYOUT_ON,
  PANES,
  TILE_COOKIE_MAX,
  arrangementOf,
  decodeTileCookie,
  defaultArrangement,
  encodeTileCookie,
  leafOf,
  openPane,
  parseTileSet,
  serializeTileSet,
  setCurrent,
  signature,
  withArrangement,
  type TileSet,
} from "@/app/lib/v2/tiles";
import type { Card, MindScreenData, MindSet } from "@/app/lib/v2/mind/types";
import { MindProvider, useMind, type MindContextValue } from "@/app/v2/_components/mind/context";
import { MIND_COPY } from "@/app/v2/_components/mind/mind-pane";

const FIXTURES = path.join(__dirname, "fixtures");

/** The fixtures as text. Read, never written: the old parser's record must stay its own. */
const readFixture = (name: string): string => readFileSync(path.join(FIXTURES, name), "utf8");

const NEW_SHAPE = readFixture("v2-desk-mind-shape.json");
const OLD_RECORD = readFixture("v2-desk-mind-shape.parsed-by-5940a9a.json");

const EM_DASH = String.fromCharCode(0x2014);
const EN_DASH = String.fromCharCode(0x2013);

const userIds = (set: TileSet) => set.layouts.map((meta) => meta.id).filter((id) => /^u[0-9]+$/.test(id));

afterEach(() => {
  cleanup();
});

// ------------------------------------------------------------- the flag

describe("the Mind layout is on the rail (Task G)", () => {
  test("the flag is on, the Mind leads the rail, and a new desk opens on it", () => {
    expect(MIND_LAYOUT_ON).toBe(true);
    expect(BUILT_IN_LAYOUTS.map((meta) => meta.id)).toEqual(["mind", "today", "week", "quests", "money"]);
    expect(EMPTY_TILE_SET.current).toBe("mind");
    // Raised to 13 in the same change, so a desk keeps room for eight of its own.
    expect(MAX_LAYOUTS).toBe(13);
    expect(MAX_LAYOUTS - BUILT_IN_LAYOUTS.length).toBe(8);
  });

  test("the pane is in the catalog, first, in its own group", () => {
    expect(PANES[0]).toMatchObject({ id: "mind", title: "Mind", short: "Mind", group: "mind" });
    expect(PANES.filter((pane) => pane.id === "mind")).toHaveLength(1);
  });

  test("its default trees exist and are the plan's, even while the layout is off", () => {
    expect(signature(defaultArrangement("wide", "mind").tree)).toBe("h58([mind]|[calendar,today])");
    expect(signature(defaultArrangement("regular", "mind").tree)).toBe("h58([mind]|[calendar,today])");
    expect(signature(defaultArrangement("compact", "mind").tree)).toBe("[mind]");
  });

  test("a stored mind layout is the catalog's, where it was stored, and a mind base is kept", () => {
    const set = parseTileSet({
      version: 1,
      layouts: [{ id: "u1", title: "Mine", base: "mind" }, { id: "mind", title: "Brain", base: "today" }],
      hidden: [],
      current: "mind",
      slots: {},
    });
    // Where the person put it on the rail is kept; only a desk without it gets it first.
    expect(set.layouts.map((meta) => meta.id)).toEqual(["u1", "mind", "today", "week", "quests", "money"]);
    expect(set.layouts[1]).toEqual({ id: "mind", title: "Mind", base: "mind" });
    expect(set.layouts[0].base).toBe("mind");
    expect(set.current).toBe("mind");
  });
});

// ------------------------------------------- old desks, in both directions

describe("a desk saved by current code", () => {
  // The old parser's record is a v1 desk as stage 1a's code saved it: no Mind
  // layout anywhere, eight layouts of the user's, Today open.
  test("gains the Mind layout first on the rail, and nothing else changes", () => {
    const set = parseTileSet(OLD_RECORD);
    const old = JSON.parse(OLD_RECORD) as { layouts: unknown[]; current: string };
    const out = JSON.parse(serializeTileSet(set)) as { layouts: unknown[] };
    expect(out).toEqual({ ...old, layouts: [{ id: "mind", title: "Mind", base: "mind" }, ...old.layouts] });
    // It still opens where it was.
    expect(set.current).toBe(old.current);
    expect(set.current).toBe("today");
  });

  test("a saved v1 cookie gains the Mind layout too, and still fits", () => {
    const set = parseTileSet(OLD_RECORD);
    const v1 = encodeTileCookie({ ...set, layouts: set.layouts.filter((meta) => meta.id !== "mind") });
    expect(v1).not.toBeNull();
    expect((v1 as string).includes("mind")).toBe(false);
    const back = decodeTileCookie(v1 as string);
    expect(back.layouts[0].id).toBe("mind");
    expect(userIds(back)).toEqual(["u1", "u2", "u3", "u4", "u5", "u6", "u7", "u8"]);
    expect(back.current).toBe("today");
  });

  test("the empty desk and a lightly changed one parse unchanged", () => {
    expect(parseTileSet(serializeTileSet(EMPTY_TILE_SET))).toEqual(EMPTY_TILE_SET);
    const changed = withArrangement(
      EMPTY_TILE_SET,
      "week",
      "wide",
      openPane(arrangementOf(EMPTY_TILE_SET, "week", "wide"), "lanes", { width: 1472, height: 700 }),
    );
    const text = serializeTileSet(changed);
    expect(serializeTileSet(parseTileSet(text))).toBe(text);
  });

  test("a desk with eight layouts of its own keeps all eight across the flip", () => {
    const set = parseTileSet(OLD_RECORD);
    expect(userIds(set)).toEqual(["u1", "u2", "u3", "u4", "u5", "u6", "u7", "u8"]);
    // Five built in and eight of the user's: exactly the most a desk holds.
    expect(set.layouts).toHaveLength(MAX_LAYOUTS);
    expect(set.hidden).toEqual(["week", "u7"]);
    // And a second read keeps them: nothing is dropped on the way back in.
    expect(userIds(parseTileSet(serializeTileSet(set)))).toEqual(userIds(set));
  });
});

describe("rollback: what main's parser (5940a9a) made of a new-shape desk", () => {
  const record = JSON.parse(OLD_RECORD) as {
    layouts: Array<{ id: string; base: string }>;
    current: string;
    slots: Record<string, Record<string, { tree: unknown; maximized: unknown; lastSpot: unknown }>>;
  };

  test("no mind is left anywhere, and all eight layouts of the user's survive", () => {
    expect(OLD_RECORD.includes('"mind"')).toBe(false);
    expect(record.layouts.map((meta) => meta.id)).toEqual([
      "today", "week", "quests", "money", "u1", "u2", "u3", "u4", "u5", "u6", "u7", "u8",
    ]);
  });

  // Each loss below is saved back by old code at its next change, so a
  // rollback loses it for good. Pinned so it is a known cost, not a surprise.
  test("the losses beyond the pane and the layout are the ones the baseline found", () => {
    // The open layout was the Mind, and falls back to Today.
    expect(record.current).toBe("today");
    // u3 was built on the Mind and silently becomes a Today layout.
    expect(record.layouts.find((meta) => meta.id === "u3")?.base).toBe("today");
    // u3's phone stack held the Mind and the calendar; only the calendar is left.
    expect(record.slots.u3.compact.tree).toMatchObject({ kind: "leaf", tabs: ["calendar"] });
    // Today's wide arrangement had the Mind maximized, a spot for it, and a
    // spot for not-today beside it. All three go.
    expect(record.slots.today.wide.maximized).toBeNull();
    expect(record.slots.today.wide.lastSpot).toEqual({});
    // The Mind layout's own arrangement goes with the layout.
    expect(Object.keys(record.slots)).toEqual(["today", "u1", "u2", "u3"]);
  });
});

describe("new code reading the new-shape desk", () => {
  const set = parseTileSet(NEW_SHAPE);
  const stored = JSON.parse(NEW_SHAPE) as { slots: Record<string, Record<string, unknown>> };

  test("keeps the Mind pane in every tree it was in, with its maximize and both spots", () => {
    const todayWide = arrangementOf(set, "today", "wide");
    expect(leafOf(todayWide.tree, "mind")?.tabs).toEqual(["mind", "today"]);
    expect(todayWide.maximized).toBe("mind");
    expect(todayWide.lastSpot).toEqual({
      mind: { beside: "today", zone: "centre", ratio: null },
      "not-today": { beside: "mind", zone: "right", ratio: 0.3 },
    });
    expect(todayWide.options).toEqual({ calendar: { days: "3" } });
    expect(leafOf(arrangementOf(set, "u1", "regular").tree, "mind")?.tabs).toEqual(["steps", "mind"]);
    expect(signature(arrangementOf(set, "u3", "wide").tree)).toBe("h70([mind]|[calendar,lanes])");
    expect(arrangementOf(set, "u3", "compact").tree).toMatchObject({
      kind: "leaf",
      tabs: ["mind", "calendar"],
      active: "calendar",
    });
  });

  test("keeps all eight layouts of the user's and the hidden ones", () => {
    expect(userIds(set)).toEqual(["u1", "u2", "u3", "u4", "u5", "u6", "u7", "u8"]);
    expect(set.hidden).toEqual(["week", "u7"]);
  });

  test("saves the trees it kept back as they were stored", () => {
    const out = JSON.parse(serializeTileSet(set)) as { slots: Record<string, Record<string, unknown>> };
    for (const [layout, cls] of [
      ["today", "wide"],
      ["u1", "regular"],
      ["u2", "wide"],
      ["u3", "wide"],
      ["u3", "compact"],
    ] as const) {
      expect(out.slots[layout][cls], `${layout} ${cls}`).toEqual(stored.slots[layout][cls]);
    }
  });

  // A base only names the default trees a layout starts from, and the catalog
  // has the Mind's on every class whether or not its layout is on the rail. So
  // a layout of the user's built on the Mind keeps its base in 1a, and saving
  // the desk does not turn it into a Today layout for good.
  test("keeps u3's base as mind, through a save and through the cookie", () => {
    expect(set.layouts.find((meta) => meta.id === "u3")?.base).toBe("mind");
    const saved = parseTileSet(JSON.parse(serializeTileSet(set)));
    expect(saved.layouts.find((meta) => meta.id === "u3")?.base).toBe("mind");
    const text = encodeTileCookie(setCurrent(set, "u3"));
    expect(text).not.toBeNull();
    expect(decodeTileCookie(text as string).layouts.find((meta) => meta.id === "u3")?.base).toBe("mind");
  });

  test("u3's classes with nothing stored start from the Mind's own default trees", () => {
    for (const cls of ["regular"] as const) {
      expect(signature(arrangementOf(set, "u3", cls).tree), cls).toBe(
        signature(defaultArrangement(cls, "mind").tree),
      );
    }
  });

  test("a stored base nobody knows still falls back on Today", () => {
    const stored = JSON.parse(NEW_SHAPE) as { layouts: Array<{ id: string; base: string }> };
    stored.layouts = stored.layouts.map((meta) => (meta.id === "u3" ? { ...meta, base: "garden" } : meta));
    expect(parseTileSet(stored).layouts.find((meta) => meta.id === "u3")?.base).toBe("today");
  });

  // In 1a these two were left out, because the Mind layout was off the rail.
  test("keeps the Mind layout and its own wide arrangement", () => {
    expect(set.layouts.some((meta) => meta.id === "mind")).toBe(true);
    expect(set.layouts).toHaveLength(MAX_LAYOUTS);
    const storedMind = stored.slots.mind;
    expect(storedMind).toBeDefined();
    const out = JSON.parse(serializeTileSet(set)) as { slots: Record<string, Record<string, unknown>> };
    for (const cls of Object.keys(storedMind)) {
      expect(out.slots.mind[cls], cls).toEqual(storedMind[cls]);
    }
  });
  test("opens on the Mind, as the stored desk did", () => {
    expect(JSON.parse(NEW_SHAPE).current).toBe("mind");
    expect(set.current).toBe("mind");
  });
});

// -------------------------------------------------------------- the cookie

describe("the cookie, with the Mind pane registered", () => {
  test("round-trips with the Mind layout open and eight long titled layouts of the user's, inside the cap", () => {
    // 24 code points, each three bytes of UTF-8, so nine cookie characters each:
    // the longest a title can be written.
    const longest = "\u20ac".repeat(24);
    const stored = JSON.parse(NEW_SHAPE) as { layouts: Array<{ id: string; title: string }>; current: string };
    stored.layouts = stored.layouts.map((meta) => (/^u/.test(meta.id) ? { ...meta, title: longest } : meta));
    stored.current = "mind";
    let set = parseTileSet(stored);
    expect(set.layouts).toHaveLength(MAX_LAYOUTS);
    for (const cls of ["regular", "wide"] as const) {
      set = withArrangement(set, "mind", cls, openPane(arrangementOf(set, "mind", cls), "lanes", { width: 1472, height: 700 }));
    }
    const text = encodeTileCookie(set);
    expect(text).not.toBeNull();
    expect((text as string).length).toBeLessThanOrEqual(TILE_COOKIE_MAX);
    const back = decodeTileCookie(text as string);
    expect(back.current).toBe("mind");
    expect(userIds(back)).toEqual(["u1", "u2", "u3", "u4", "u5", "u6", "u7", "u8"]);
    for (const cls of ["regular", "wide"] as const) {
      expect(signature(arrangementOf(back, "mind", cls).tree), cls).toBe(signature(arrangementOf(set, "mind", cls).tree));
    }
  });

  test("round-trips a layout with the Mind open in it on every class, inside the cap", () => {
    let set = setCurrent(parseTileSet(NEW_SHAPE), "u3");
    set = withArrangement(set, "u3", "regular", openPane(arrangementOf(set, "u3", "regular"), "mind", { width: 896, height: 600 }));
    const text = encodeTileCookie(set);
    expect(text).not.toBeNull();
    expect((text as string).length).toBeLessThanOrEqual(TILE_COOKIE_MAX);
    expect((text as string).includes("mind")).toBe(true);
    const back = decodeTileCookie(text as string);
    expect(back.current).toBe("u3");
    for (const cls of ["compact", "regular", "wide"] as const) {
      expect(signature(arrangementOf(back, "u3", cls).tree), cls).toBe(
        signature(arrangementOf(set, "u3", cls).tree),
      );
      expect(leafOf(arrangementOf(back, "u3", cls).tree, "mind"), cls).not.toBeNull();
    }
    expect(back.layouts.map((meta) => [meta.id, meta.title, meta.base])).toEqual(
      set.layouts.map((meta) => [meta.id, meta.title, meta.base]),
    );
  });
});

// -------------------------------------------------------- the desk's data

describe("the desk carries the Mind's data", () => {
  test("the sample desk has a Mind, the same on every call, with invented content", () => {
    const first = sampleDesk(null).mind;
    expect(first).not.toBeNull();
    expect(sampleDesk(null).mind).toEqual(first);
    expect(sampleDesk("2026-04-20").mind).toEqual(first);
    expect(first?.concerns.length).toBeGreaterThan(0);
    for (const concern of first?.concerns ?? []) {
      expect(concern.path.endsWith(".md")).toBe(true);
      expect(["people", "projects", "areas", "topics"]).toContain(concern.role);
    }
  });

  test("the Mind pane's words carry no em dash and no en dash", () => {
    for (const text of Object.values(MIND_COPY)) {
      expect(text.includes(EM_DASH), text).toBe(false);
      expect(text.includes(EN_DASH), text).toBe(false);
    }
  });
});

// ------------------------------------------------------------- the context

// --------------------------------------------------------- the Mind's types

describe("the Mind's types carry what a card's state is worked out from", () => {
  // Plan 4.2: "changed" is measured against the item as it was placed, and
  // "unread" shows the last known title. The source only says what the item is
  // now, so without something kept on the card two histories that must give
  // different states would hand the engine the very same inputs.
  test("a card placed as Zine and one placed as Zine v2 are told apart", () => {
    const board = (card: Card): MindSet => ({
      version: 1,
      regions: [{ id: "r1", name: "making", private: false, col: 1, row: 1, cols: 6, collapsed: false }],
      cards: [card],
      tray: [],
      links: {},
      muted: [],
    });
    const base: Card = { id: "c1", ref: { kind: "group", id: "g1" }, region: "r1", index: 0, size: 1, placedBy: "user" };
    const now: MindScreenData = {
      vaultReadAt: null,
      concerns: [],
      groups: [{ id: "g1", name: "Zine v2", color: "#888888", openCount: 1, nextTask: null, calendarId: null }],
      ideas: [],
      initial: null,
    };
    const placedEarlier = board({ ...base, seen: { title: "Zine", on: null } });
    const placedAfter = board({ ...base, seen: { title: "Zine v2", on: null } });
    expect(JSON.stringify([placedEarlier, now])).not.toBe(JSON.stringify([placedAfter, now]));
    // What an unread card shows is on the card itself, not in the source's data.
    expect(placedEarlier.cards[0].seen?.title).toBe("Zine");
    // Optional, so a board saved without it is still a MindSet.
    const older: MindSet = board(base);
    expect(older.cards[0].seen).toBeUndefined();
  });
});

describe("the Mind's context", () => {
  function capture(wrap: (child: ReactNode) => ReactNode): { current: MindContextValue } {
    const seen = { current: null as unknown as MindContextValue };
    function Probe() {
      seen.current = useMind();
      return null;
    }
    render(wrap(createElement(Probe)));
    return seen;
  }

  test("answers the neutral value outside a provider, and its setters change nothing", () => {
    const seen = capture((child) => child);
    expect(seen.current.focus).toBeNull();
    expect(seen.current.room).toBe(false);
    expect(() => seen.current.setFocus({ path: "Projects/Short film.md", groups: [] })).not.toThrow();
    expect(() => seen.current.setRoom(true)).not.toThrow();
    expect(Object.isFrozen(seen.current)).toBe(true);
  });

  test("inside a provider, holds a focus and room view", () => {
    const seen = capture((child) => createElement(MindProvider, null, child));
    expect(seen.current.focus).toBeNull();
    act(() => seen.current.setFocus({ path: "Projects/Short film.md", groups: ["g1"] }));
    expect(seen.current.focus).toEqual({ path: "Projects/Short film.md", groups: ["g1"] });
    act(() => seen.current.setRoom(true));
    expect(seen.current.room).toBe(true);
    act(() => seen.current.setFocus(null));
    expect(seen.current.focus).toBeNull();
  });
});
