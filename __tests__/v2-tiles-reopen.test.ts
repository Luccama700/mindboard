// Reopen where it was (D1 of the 23 December code-quality audit).
//
// The audit's probe closed and reopened every pane of the eight tiled default
// layouts and printed every pane that came back somewhere else: wide Today's
// calendar went from 947x1000 to 470x666, wide Money's forecast from 985x1000
// to 489x497. A spot remembered one pane of the sibling it sat beside, so a
// sibling that was itself a split got only one of its corners split.
//
// Here the probe is an assertion: closing a pane and opening it again leaves
// the same tree shape (ratios included) and the same rectangle for that pane,
// in every tiled default. Compact is one stack and has no rectangles to keep.

import { describe, expect, test } from "vitest";

import {
  closePane,
  defaultArrangement,
  layoutTree,
  leafOf,
  leavesOf,
  openPane,
  setRatio,
  signature,
  type Arrangement,
  type PaneId,
  type Workspace,
} from "@/app/lib/v2/tiles";
import {
  EMPTY_TILE_SET as NEW_DESK,
  arrangementOf,
  parseTileSet,
  serializeTileSet,
  withArrangement,
  type ScreenClass,
} from "@/app/lib/v2/tiles";
import { mergeThree } from "@/app/v2/_desk/persist";
import { tilesReducer, type TilesState } from "@/app/v2/_desk/use-tiles";

// These tests drive the tile engine on a desk that opens on Today, as every
// desk did before the Mind layout came on (Task G). The Mind layout is on the
// rail here too; which layout a NEW desk opens on is pinned in
// v2-mind-spine.test.ts.
const EMPTY_TILE_SET = Object.freeze({ ...NEW_DESK, current: "today" }) as typeof NEW_DESK;

const WORKSPACES = {
  regular: { width: 1300, height: 800 },
  wide: { width: 1900, height: 1000 },
} as const;

function rectOf(arrangement: Arrangement, pane: PaneId, workspace: Workspace): string {
  const leaf = leafOf(arrangement.tree, pane);
  if (leaf === null) return "closed";
  const rect = layoutTree(arrangement, workspace).leaves.find((candidate) => candidate.leafId === leaf.id);
  return rect === undefined ? "unplaced" : `${rect.x},${rect.y},${rect.w}x${rect.h}`;
}

describe("a closed pane reopens where it was", () => {
  for (const cls of ["regular", "wide"] as const) {
    for (const base of ["today", "week", "quests", "money"] as const) {
      test(`${cls} ${base}: every pane, closed and reopened, keeps its rectangle`, () => {
        const workspace = WORKSPACES[cls];
        const start = defaultArrangement(cls, base);
        const panes = leavesOf(start.tree).flatMap((leaf) => leaf.tabs);
        let probed = 0;
        for (const pane of panes) {
          const closed = closePane(start, pane);
          if (closed === start) continue;
          probed += 1;
          const back = openPane(closed, pane, workspace);
          expect(signature(back.tree), `${cls}/${base} "${pane}"`).toBe(signature(start.tree));
          expect(rectOf(back, pane, workspace), `${cls}/${base} "${pane}"`).toBe(rectOf(start, pane, workspace));
          // Back where it was, it has no spot left to make the layout look changed.
          expect(Object.prototype.hasOwnProperty.call(back.lastSpot, pane)).toBe(false);
        }
        expect(probed).toBeGreaterThan(0);
      });
    }
  }

  test("a tab comes back to its own place in the strip, in front", () => {
    for (const cls of ["regular", "wide"] as const) {
      for (const base of ["today", "week", "quests", "money"] as const) {
        const start = defaultArrangement(cls, base);
        for (const leaf of leavesOf(start.tree)) {
          if (leaf.tabs.length < 2) continue;
          for (const pane of leaf.tabs) {
            const back = openPane(closePane(start, pane), pane, WORKSPACES[cls]);
            const landed = leafOf(back.tree, pane);
            expect(landed?.tabs, `${cls}/${base} "${pane}"`).toEqual(leaf.tabs);
            expect(landed?.active).toBe(pane);
            expect(back.focus).toBe(pane);
          }
        }
      }
    }
  });

  test("a divider nudged inside the sibling since: the pane still wraps the whole sibling", () => {
    const workspace = WORKSPACES.wide;
    const start = defaultArrangement("wide", "today");
    const calendar = "calendar";
    const closed = closePane(start, calendar);
    expect(closed).not.toBe(start);
    // The sibling of the calendar is now the whole tree; nudge one of its dividers.
    const tree = closed.tree;
    expect(tree?.kind).toBe("split");
    if (tree === null || tree.kind !== "split") return;
    const nudged = setRatio(closed, tree.id, tree.ratio + 0.07, 2000);
    expect(nudged).not.toBe(closed);
    const back = openPane(nudged, calendar, workspace);
    // Same shape around the calendar as before the close, so its rectangle is the old one.
    expect(rectOf(back, calendar, workspace)).toBe(rectOf(start, calendar, workspace));
  });

  test("a spot saved before the place was saved (three fields only) reopens as it always did", () => {
    const start = defaultArrangement("wide", "today");
    const closed = closePane(start, "calendar");
    const spot = closed.lastSpot.calendar;
    // What an older build wrote: the three fields and nothing else.
    const loaded: Arrangement = { ...closed, lastSpot: { calendar: { ...spot } } };
    const back = openPane(loaded, "calendar", WORKSPACES.wide);
    expect(leafOf(back.tree, "calendar")).not.toBeNull();
    // Beside one pane of the old sibling: still open, still somewhere sensible, just not exact.
    expect(leafOf(back.tree, spot.beside)).not.toBeNull();
  });

  test("the same close on the same tree writes the same spot", () => {
    const start = defaultArrangement("wide", "money");
    for (const pane of leavesOf(start.tree).flatMap((leaf) => leaf.tabs)) {
      const one = closePane(start, pane);
      const two = closePane(start, pane);
      expect(one.lastSpot).toEqual(two.lastSpot);
      expect(signature(openPane(one, pane, null).tree)).toBe(signature(openPane(two, pane, null).tree));
    }
  });

  test("through the desk's reducer, with other changes in between, it still comes back whole", () => {
    // The real path: close from the header, then the person does other things
    // (a divider moved, another pane maximized and restored), then reopens.
    const workspace = WORKSPACES.wide;
    const set = EMPTY_TILE_SET;
    const layout = set.current;
    expect(layout).toBe("today");
    let state: TilesState = { set, cls: "wide" };
    const now = () => arrangementOf(state.set, layout, "wide");
    const before = rectOf(now(), "calendar", workspace);

    state = tilesReducer(state, { type: "close", cls: "wide", pane: "calendar" });
    expect(leafOf(now().tree, "calendar")).toBeNull();
    const tree = now().tree;
    if (tree === null || tree.kind !== "split") throw new Error("expected a split after the close");
    state = tilesReducer(state, { type: "ratio", cls: "wide", splitId: tree.id, ratio: tree.ratio + 0.05, size: 1900, layout });
    const other = leavesOf(now().tree)[0].active;
    state = tilesReducer(state, { type: "maximize", cls: "wide", pane: other });
    state = tilesReducer(state, { type: "maximize", cls: "wide", pane: other });
    state = tilesReducer(state, { type: "open", cls: "wide", pane: "calendar", workspace });
    // The divider moved inside the sibling, so the sibling's inner sizes differ,
    // but the calendar wraps the whole of it again: same side, same share.
    expect(rectOf(now(), "calendar", workspace)).toBe(before);
  });

  test("two panes closed, reopened in the other order: both back where they were", () => {
    const workspace = WORKSPACES.wide;
    for (const base of ["today", "week", "quests", "money"] as const) {
      const start = defaultArrangement("wide", base);
      const panes = leavesOf(start.tree).filter((leaf) => leaf.tabs.length === 1).map((leaf) => leaf.active);
      if (panes.length < 3) continue;
      const [a, b] = panes;
      const closed = closePane(closePane(start, a), b);
      const back = openPane(openPane(closed, b, workspace), a, workspace);
      expect(signature(back.tree), `${base}: ${a} then ${b}`).toBe(signature(start.tree));
    }
  });
});

// The place is saved with the desk: a pane closed today and reopened after a
// reload (or after another tab wrote the desk) comes back exactly where it was.
describe("a closed pane reopens where it was, after the desk is saved and read again", () => {
  /** The arrangement as the saved desk hands it back: written, read, nothing kept in memory. */
  function reloaded(arrangement: Arrangement, base: string, cls: ScreenClass): Arrangement {
    const text = serializeTileSet(withArrangement(EMPTY_TILE_SET, base, cls, arrangement));
    return arrangementOf(parseTileSet(text), base, cls);
  }

  test("wide Today's calendar: 947x1000 before, and 947x1000 after a reload, not 470x666", () => {
    const workspace = WORKSPACES.wide;
    const start = defaultArrangement("wide", "today");
    expect(rectOf(start, "calendar", workspace)).toMatch(/,947x1000$/);
    const back = openPane(reloaded(closePane(start, "calendar"), "today", "wide"), "calendar", workspace);
    expect(rectOf(back, "calendar", workspace)).toBe(rectOf(start, "calendar", workspace));
    expect(signature(back.tree)).toBe(signature(start.tree));
  });

  for (const cls of ["regular", "wide"] as const) {
    for (const base of ["today", "week", "quests", "money"] as const) {
      test(`${cls} ${base}: every pane, closed, saved, read and reopened, keeps its rectangle and tab place`, () => {
        const workspace = WORKSPACES[cls];
        const start = defaultArrangement(cls, base);
        const panes = leavesOf(start.tree).flatMap((leaf) => leaf.tabs);
        let probed = 0;
        for (const pane of panes) {
          const closed = closePane(start, pane);
          if (closed === start) continue;
          probed += 1;
          const back = openPane(reloaded(closed, base, cls), pane, workspace);
          expect(signature(back.tree), `${cls}/${base} "${pane}"`).toBe(signature(start.tree));
          expect(rectOf(back, pane, workspace), `${cls}/${base} "${pane}"`).toBe(rectOf(start, pane, workspace));
          expect(leafOf(back.tree, pane)?.tabs).toEqual(leafOf(start.tree, pane)?.tabs);
        }
        expect(probed).toBeGreaterThan(0);
      });
    }
  }

  test("after a reload and a divider nudged inside the sibling, it still wraps the whole sibling", () => {
    const workspace = WORKSPACES.wide;
    const start = defaultArrangement("wide", "today");
    const read = reloaded(closePane(start, "calendar"), "today", "wide");
    const tree = read.tree;
    expect(tree?.kind).toBe("split");
    if (tree === null || tree.kind !== "split") return;
    // The saved signature no longer matches; the shape read back from it does.
    const nudged = setRatio(read, tree.id, tree.ratio + 0.07, 2000);
    expect(nudged).not.toBe(read);
    const back = openPane(nudged, "calendar", workspace);
    expect(rectOf(back, "calendar", workspace)).toBe(rectOf(start, "calendar", workspace));
  });

  test("the saved text is stable: read and written again, it is the same text", () => {
    for (const cls of ["regular", "wide"] as const) {
      for (const base of ["today", "week", "quests", "money"] as const) {
        const start = defaultArrangement(cls, base);
        for (const pane of leavesOf(start.tree).flatMap((leaf) => leaf.tabs)) {
          const text = serializeTileSet(withArrangement(EMPTY_TILE_SET, base, cls, closePane(start, pane)));
          expect(serializeTileSet(parseTileSet(text))).toBe(text);
        }
      }
    }
  });

  test("a saved place that does not read is ignored, and the spot is kept", () => {
    const start = defaultArrangement("wide", "today");
    const closed = closePane(start, "calendar");
    const text = serializeTileSet(withArrangement(EMPTY_TILE_SET, "today", "wide", closed));
    const stored = JSON.parse(text) as unknown;
    const spotIn = (value: unknown): Record<string, unknown> => {
      // Find the one saved spot for the calendar, wherever the desk keeps it.
      const found: Record<string, unknown>[] = [];
      const walk = (node: unknown) => {
        if (node === null || typeof node !== "object") return;
        const record = node as Record<string, unknown>;
        const last = record.lastSpot as Record<string, unknown> | undefined;
        if (last !== undefined && last !== null && typeof last === "object" && "calendar" in last) {
          found.push(last.calendar as Record<string, unknown>);
        }
        for (const child of Object.values(record)) walk(child);
      };
      walk(value);
      expect(found).toHaveLength(1);
      return found[0];
    };
    const saved = spotIn(stored);
    expect(typeof saved.path).toBe("string");
    expect(typeof saved.sibling).toBe("string");

    const bad: Array<Record<string, unknown>> = [
      { path: "012" },
      { path: "0".repeat(200) },
      { path: 7 },
      { sibling: "<script>" },
      { sibling: "x".repeat(5000) },
      { sibling: null },
      { index: 1 },
    ];
    const plainBack = openPane(
      { ...closed, lastSpot: { calendar: { ...closed.lastSpot.calendar } } },
      "calendar",
      WORKSPACES.wide,
    );
    for (const change of bad) {
      const copy = JSON.parse(text) as unknown;
      const spot = spotIn(copy);
      Object.assign(spot, change);
      if (!("path" in change) && !("sibling" in change)) {
        delete spot.path;
        delete spot.sibling;
      }
      const read = arrangementOf(parseTileSet(JSON.stringify(copy)), "today", "wide");
      const kept = read.lastSpot.calendar;
      expect(kept, JSON.stringify(change)).toEqual(closed.lastSpot.calendar);
      // With the place ignored it reopens the old way, beside one pane.
      expect(signature(openPane(read, "calendar", WORKSPACES.wide).tree), JSON.stringify(change)).toBe(
        signature(plainBack.tree),
      );
    }

    // A tab's spot: an index that is not a small whole number is ignored too.
    // Wide Week stacks Did not fit and Past due as tabs of one leaf.
    const week = defaultArrangement("wide", "week");
    const tabbed = leavesOf(week.tree).find((leaf) => leaf.tabs.length > 1);
    expect(tabbed).toBeDefined();
    const pane = tabbed!.tabs[0];
    const closedTab = closePane(week, pane);
    const tabText = serializeTileSet(withArrangement(EMPTY_TILE_SET, "week", "wide", closedTab));
    expect(tabText).toMatch(/"index":0/);
    // Read back as saved, it returns to the front of the strip, where it was.
    const asSaved = arrangementOf(parseTileSet(tabText), "week", "wide");
    expect(leafOf(openPane(asSaved, pane, WORKSPACES.wide).tree, pane)?.tabs[0]).toBe(pane);
    for (const index of [-1, 1.5, "0", 10_000]) {
      const changed = tabText.replace(/"index":0/, `"index":${JSON.stringify(index)}`);
      const read = arrangementOf(parseTileSet(changed), "week", "wide");
      expect(read.lastSpot[pane], String(index)).toEqual(closedTab.lastSpot[pane]);
      // Ignored, so it comes back at the end of the strip, as before the place was saved.
      expect(leafOf(openPane(read, pane, WORKSPACES.wide).tree, pane)?.tabs.at(-1)).toBe(pane);
    }
  });
});

describe("a closed pane reopens where it was, after another tab writes the desk", () => {
  test("the merge with another tab's write keeps the place, and so does saving what it made", () => {
    const workspace = WORKSPACES.wide;
    const start = defaultArrangement("wide", "today");
    const base = EMPTY_TILE_SET;
    // This tab closed the calendar on wide Today; the other tab changed Money.
    const mine = withArrangement(base, "today", "wide", closePane(start, "calendar"));
    const money = arrangementOf(base, "money", "wide");
    const theirs = withArrangement(base, "money", "wide", closePane(money, leavesOf(money.tree)[0].tabs[0]));
    const merged = mergeThree(base, mine, theirs);
    const kept = arrangementOf(merged, "today", "wide");
    expect(Object.prototype.hasOwnProperty.call(kept.lastSpot, "calendar")).toBe(true);
    const back = openPane(kept, "calendar", workspace);
    expect(rectOf(back, "calendar", workspace)).toBe(rectOf(start, "calendar", workspace));
    // And the merged desk, written and read again, still knows it.
    const again = arrangementOf(parseTileSet(serializeTileSet(merged)), "today", "wide");
    expect(rectOf(openPane(again, "calendar", workspace), "calendar", workspace)).toBe(rectOf(start, "calendar", workspace));
  });
});
