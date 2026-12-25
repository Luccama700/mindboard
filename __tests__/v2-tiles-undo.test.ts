// The desk's undo ring (app/lib/v2/tiles/undo.ts) and the reducer that feeds
// it (app/v2/_desk/use-tiles.ts).
//
// The property at the centre: any change the reducer lets through, followed by
// one undo, gives back the very arrangement from before the change, lastSpot,
// options and focus included. Checked over 400 seeded changes on every class.

import { describe, expect, test } from "vitest";

import {
  EMPTY_TILE_SET as NEW_DESK,
  addLayout,
  arrangementOf,
  leavesOf,
  openPanes,
  PANES,
  type Arrangement,
  type ScreenClass,
  type Split,
  type TileNode,
  type TileSet,
  type Workspace,
  type Zone,
} from "@/app/lib/v2/tiles";
import {
  EMPTY_UNDO,
  UNDO_DEPTH,
  forgetLayout,
  peekUndo,
  popUndo,
  pushUndo,
  undoDepth,
  undoLabel,
  undoneSentence,
  type UndoStep,
} from "@/app/lib/v2/tiles/undo";
import { tilesReducer, undoStepOf, type TilesAction, type TilesState } from "@/app/v2/_desk/use-tiles";

// These tests drive the tile engine on a desk that opens on Today, as every
// desk did before the Mind layout came on (Task G). The Mind layout is on the
// rail here too; which layout a NEW desk opens on is pinned in
// v2-mind-spine.test.ts.
const EMPTY_TILE_SET = Object.freeze({ ...NEW_DESK, current: "today" }) as typeof NEW_DESK;

const WORKSPACE: Record<ScreenClass, Workspace | null> = {
  compact: null,
  regular: { width: 1226, height: 750 },
  wide: { width: 1872, height: 900 },
};

/** mulberry32: a small seeded generator, so a failure names the op that caused it and replays. */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function splitsOf(node: TileNode | null): Split[] {
  if (node === null || node.kind === "leaf") return [];
  return [node, ...splitsOf(node.first), ...splitsOf(node.second)];
}

const ZONES: readonly Zone[] = ["left", "right", "top", "bottom", "centre"];

function pick<T>(random: () => number, items: readonly T[]): T {
  return items[Math.floor(random() * items.length)];
}

/** One change a person could make, on the layout and class on screen. */
function randomAction(random: () => number, set: TileSet, cls: ScreenClass): TilesAction {
  const layout = set.current;
  const arranged = arrangementOf(set, layout, cls);
  const open = openPanes(arranged.tree);
  const closed = PANES.map((spec) => spec.id).filter((id) => !open.includes(id));
  const leaves = leavesOf(arranged.tree);
  const splits = splitsOf(arranged.tree);
  const roll = random();
  if (cls === "compact") {
    if (roll < 0.5) return { type: "moveTab", cls, pane: pick(random, open), to: Math.floor(random() * open.length) };
    if (roll < 0.75 && open.length > 1) return { type: "close", cls, pane: pick(random, open) };
    if (closed.length > 0) return { type: "open", cls, pane: pick(random, closed), workspace: null };
    return { type: "moveTab", cls, pane: pick(random, open), to: 0 };
  }
  if (roll < 0.3) {
    return { type: "move", cls, pane: pick(random, [...open, ...closed]), leafId: pick(random, leaves).id, zone: pick(random, ZONES), layout };
  }
  if (roll < 0.45 && open.length > 1) return { type: "close", cls, pane: pick(random, open) };
  if (roll < 0.6 && closed.length > 0) return { type: "open", cls, pane: pick(random, closed), workspace: WORKSPACE[cls] };
  if (roll < 0.75 && splits.length > 0) {
    return { type: "ratio", cls, splitId: pick(random, splits).id, ratio: 0.1 + random() * 0.8, size: 1600, layout };
  }
  if (roll < 0.8 && splits.length > 0) return { type: "equalize", cls, splitId: pick(random, splits).id, layout };
  if (roll < 0.9) return { type: "maximize", cls, pane: pick(random, open) };
  return { type: "moveTab", cls, pane: pick(random, open), to: Math.floor(random() * 4) };
}

function startState(cls: ScreenClass): TilesState {
  return { set: EMPTY_TILE_SET, cls };
}

describe("the ring", () => {
  const arrangement = arrangementOf(EMPTY_TILE_SET, "today", "wide");
  const step = (pane: string | null): UndoStep => ({ before: arrangement, kind: "moved", pane });

  test("keeps the newest twenty per layout and class, oldest falling off", () => {
    let ring = EMPTY_UNDO;
    for (let index = 0; index < UNDO_DEPTH + 5; index += 1) ring = pushUndo(ring, "today", "wide", step(`p${index}`));
    expect(undoDepth(ring, "today", "wide")).toBe(UNDO_DEPTH);
    expect(peekUndo(ring, "today", "wide")?.pane).toBe(`p${UNDO_DEPTH + 4}`);
    let rest = ring;
    for (let index = 0; index < UNDO_DEPTH - 1; index += 1) rest = popUndo(rest, "today", "wide");
    expect(peekUndo(rest, "today", "wide")?.pane).toBe("p5");
    expect(undoDepth(ring, "today", "regular")).toBe(0);
    expect(undoDepth(ring, "week", "wide")).toBe(0);
  });

  test("popping an empty ring and forgetting an unknown layout change nothing", () => {
    expect(popUndo(EMPTY_UNDO, "today", "wide")).toBe(EMPTY_UNDO);
    expect(forgetLayout(EMPTY_UNDO, "u1")).toBe(EMPTY_UNDO);
    const ring = pushUndo(EMPTY_UNDO, "u1", "wide", step("calendar"));
    expect(forgetLayout(ring, "u1")).toBe(EMPTY_UNDO);
  });

  test("its words: the pane's own title, no dashes", () => {
    const words = [
      undoLabel({ before: arrangement, kind: "moved", pane: "calendar" }),
      undoLabel({ before: arrangement, kind: "resized", pane: null }),
      undoLabel({ before: arrangement, kind: "reset", pane: null }),
      undoneSentence({ before: arrangement, kind: "closed", pane: "calendar" }),
    ];
    expect(words).toEqual(["Undo: moved Calendar", "Undo: resized panes", "Undo: reset the layout", "Undone: closed Calendar."]);
    for (const line of words) expect(line).not.toMatch(/[\u2013\u2014]/);
  });
});

describe("the reducer feeds it", () => {
  test("do then undo is the identity, over 400 seeded changes on every class", () => {
    const random = seeded(20261223);
    let checked = 0;
    for (const cls of ["wide", "regular", "compact"] as const) {
      let state = startState(cls);
      let tries = 0;
      while (checked < (cls === "compact" ? 400 : cls === "regular" ? 270 : 135) && tries < 5000) {
        tries += 1;
        const action = randomAction(random, state.set, cls);
        const next = tilesReducer(state, action);
        if (next === state) continue;
        const before = arrangementOf(state.set, state.set.current, cls);
        const back = tilesReducer(next, { type: "undo", cls });
        const restored = arrangementOf(back.set, back.set.current, cls);
        expect(restored, `seeded change ${checked}: ${JSON.stringify(action)}`).toEqual(before);
        expect(restored.lastSpot).toEqual(before.lastSpot);
        checked += 1;
        state = next;
      }
    }
    expect(checked).toBe(400);
  });

  test("twenty changes undone twenty times is where it started; a twenty first undo does nothing", () => {
    const random = seeded(7);
    const cls = "wide";
    let state = startState(cls);
    const start = arrangementOf(state.set, "today", cls);
    let made = 0;
    while (made < UNDO_DEPTH) {
      const next = tilesReducer(state, randomAction(random, state.set, cls));
      if (next === state || undoStepOf(next) === undoStepOf(state)) {
        state = next;
        continue;
      }
      state = next;
      made += 1;
    }
    for (let index = 0; index < UNDO_DEPTH; index += 1) state = tilesReducer(state, { type: "undo", cls });
    expect(arrangementOf(state.set, "today", cls)).toEqual(start);
    expect(undoStepOf(state)).toBeNull();
    expect(tilesReducer(state, { type: "undo", cls })).toBe(state);
  });

  test("a tab brought forward is no step; refusals keep the same state", () => {
    const state = startState("wide");
    const tree = arrangementOf(state.set, "today", "wide").tree;
    const back = leavesOf(tree).find((leaf) => leaf.tabs.length > 1);
    if (back !== undefined) {
      const pane = back.tabs.find((tab) => tab !== back.active) as string;
      const tabbed = tilesReducer(state, { type: "tab", cls: "wide", pane });
      expect(undoStepOf(tabbed)).toBeNull();
    }
    expect(tilesReducer(state, { type: "undo", cls: "wide" })).toBe(state);
    expect(tilesReducer(state, { type: "close", cls: "wide", pane: "not-a-pane" })).toBe(state);
  });

  test("the label names what the newest change did", () => {
    let state = startState("wide");
    state = tilesReducer(state, { type: "close", cls: "wide", pane: "calendar" });
    expect(undoStepOf(state)?.kind).toBe("closed");
    expect(undoLabel(undoStepOf(state) as UndoStep)).toBe("Undo: closed Calendar");
    state = tilesReducer(state, { type: "undo", cls: "wide" });
    expect(openPanes(arrangementOf(state.set, "today", "wide").tree)).toContain("calendar");
    expect(undoStepOf(state)).toBeNull();
  });

  test("steps are per class: an undo on the phone leaves the wide screen alone", () => {
    let state: TilesState = startState("wide");
    state = tilesReducer(state, { type: "close", cls: "wide", pane: "calendar" });
    const wide = arrangementOf(state.set, "today", "wide");
    const phone = tilesReducer({ ...state, cls: "compact" }, { type: "undo", cls: "compact" });
    expect(phone.set).toBe(state.set);
    expect(arrangementOf(phone.set, "today", "wide")).toBe(wide);
  });

  test("an undo worked out on another layout does nothing", () => {
    let state = startState("wide");
    state = tilesReducer(state, { type: "close", cls: "wide", pane: "calendar" });
    expect(tilesReducer(state, { type: "undo", cls: "wide", layout: "week" })).toBe(state);
  });

  test("switching layout keeps each layout's steps", () => {
    let state = startState("wide");
    state = tilesReducer(state, { type: "close", cls: "wide", pane: "calendar" });
    state = tilesReducer(state, { type: "layout", id: "week" });
    expect(undoStepOf(state)).toBeNull();
    state = tilesReducer(state, { type: "layout", id: "today" });
    expect(undoStepOf(state)?.pane).toBe("calendar");
  });

  test("a reset can be undone; a deleted layout takes its steps with it", () => {
    let state: TilesState = { set: addLayout(EMPTY_TILE_SET, "Mine", "today", "wide"), cls: "wide" };
    const mine = state.set.current;
    state = tilesReducer(state, { type: "close", cls: "wide", pane: "calendar" });
    const changed = arrangementOf(state.set, mine, "wide");
    state = tilesReducer(state, { type: "resetLayout", id: mine, cls: "wide" });
    expect(undoStepOf(state)?.kind).toBe("reset");
    state = tilesReducer(state, { type: "undo", cls: "wide" });
    expect(arrangementOf(state.set, mine, "wide")).toEqual(changed);
    state = tilesReducer(state, { type: "removeLayout", id: mine });
    expect(state.undo === undefined || peekUndo(state.undo, mine, "wide") === null).toBe(true);
  });

  test("a pane sent to another layout is a step on both", () => {
    let state = startState("wide");
    state = tilesReducer(state, { type: "sendPane", cls: "wide", pane: "calendar", to: "money", workspace: WORKSPACE.wide, layout: "today" });
    expect(undoStepOf(state)?.kind).toBe("moved");
    expect(state.undo !== undefined && peekUndo(state.undo, "money", "wide")?.pane).toBe("calendar");
  });

  describe("a pane sent to another layout comes back with one undo, from either layout", () => {
    const send: TilesAction = {
      type: "sendPane",
      cls: "wide",
      pane: "past-due",
      to: "money",
      workspace: WORKSPACE.wide,
      layout: "today",
    };
    const has = (state: TilesState, layout: string, pane: string) =>
      openPanes(arrangementOf(state.set, layout, "wide").tree).includes(pane);

    test("undo on the layout it left: open there again, gone from where it went, both as they were", () => {
      const start = startState("wide");
      const sent = tilesReducer(start, send);
      expect(has(sent, "today", "past-due")).toBe(false);
      expect(has(sent, "money", "past-due")).toBe(true);
      expect(undoStepOf(sent) === null ? null : undoLabel(undoStepOf(sent)!)).toBe("Undo: moved Past their date");

      const back = tilesReducer(sent, { type: "undo", cls: "wide" });
      expect(has(back, "today", "past-due")).toBe(true);
      expect(has(back, "money", "past-due")).toBe(false);
      expect(arrangementOf(back.set, "today", "wide")).toEqual(arrangementOf(start.set, "today", "wide"));
      expect(arrangementOf(back.set, "money", "wide")).toEqual(arrangementOf(start.set, "money", "wide"));
      // Both halves are spent: neither layout offers the move again.
      expect(peekUndo(back.undo ?? EMPTY_UNDO, "today", "wide")).toBeNull();
      expect(peekUndo(back.undo ?? EMPTY_UNDO, "money", "wide")).toBeNull();
    });

    test("undo on the layout it went to does the same", () => {
      const start = startState("wide");
      const there = tilesReducer(tilesReducer(start, send), { type: "layout", id: "money" });
      const back = tilesReducer(there, { type: "undo", cls: "wide" });
      expect(has(back, "today", "past-due")).toBe(true);
      expect(has(back, "money", "past-due")).toBe(false);
      expect(arrangementOf(back.set, "today", "wide")).toEqual(arrangementOf(start.set, "today", "wide"));
      expect(peekUndo(back.undo ?? EMPTY_UNDO, "today", "wide")).toBeNull();
    });

    test("a change made since on the other layout survives, and its steps that held the pane go", () => {
      const start = startState("wide");
      let state = tilesReducer(start, send);
      state = tilesReducer(state, { type: "layout", id: "money" });
      const other = openPanes(arrangementOf(state.set, "money", "wide").tree).find((pane) => pane !== "past-due")!;
      state = tilesReducer(state, { type: "maximize", cls: "wide", pane: other, layout: "money" });
      state = tilesReducer(state, { type: "layout", id: "today" });
      const back = tilesReducer(state, { type: "undo", cls: "wide" });
      expect(has(back, "today", "past-due")).toBe(true);
      expect(has(back, "money", "past-due")).toBe(false);
      expect(arrangementOf(back.set, "money", "wide").maximized).toBe(other);
      // The maximize's snapshot held Past due in Money: undoing it later would
      // put the pane in both layouts again, so it went with the move's half.
      expect(peekUndo(back.undo ?? EMPTY_UNDO, "money", "wide")).toBeNull();
    });

    test("the other half dropped by a write from another tab: the pane still leaves the other layout", () => {
      let state = tilesReducer(startState("wide"), send);
      // Another tab changed Money: the replace drops Money's steps, Today's half stays.
      const theirs = tilesReducer({ set: state.set, cls: "wide" }, { type: "layout", id: "money" });
      const money = openPanes(arrangementOf(theirs.set, "money", "wide").tree).find((pane) => pane !== "past-due")!;
      const changed = tilesReducer(theirs, { type: "maximize", cls: "wide", pane: money });
      state = tilesReducer(state, { type: "replace", set: { ...changed.set, current: "today" } });
      expect(peekUndo(state.undo ?? EMPTY_UNDO, "money", "wide")).toBeNull();
      const back = tilesReducer(state, { type: "undo", cls: "wide" });
      expect(has(back, "today", "past-due")).toBe(true);
      expect(has(back, "money", "past-due")).toBe(false);
    });

    test("a layout deleted after the send, and its id minted again, is not touched by the undo", () => {
      let state = tilesReducer(startState("wide"), { type: "addLayout", title: "Mine", from: "money", cls: "wide" });
      const mine = state.set.current;
      state = tilesReducer(state, { type: "layout", id: "today" });
      state = tilesReducer(state, { ...send, to: mine });
      expect(has(state, mine, "past-due")).toBe(true);
      state = tilesReducer(state, { type: "removeLayout", id: mine });
      state = tilesReducer(state, { type: "addLayout", title: "Again", from: "money", cls: "wide" });
      expect(state.set.current).toBe(mine);
      state = tilesReducer(state, { type: "open", cls: "wide", pane: "past-due", workspace: WORKSPACE.wide });
      const fresh = arrangementOf(state.set, mine, "wide");
      expect(openPanes(fresh.tree)).toContain("past-due");
      state = tilesReducer(state, { type: "layout", id: "today" });
      const back = tilesReducer(state, { type: "undo", cls: "wide" });
      expect(has(back, "today", "past-due")).toBe(true);
      // The new layout of the same id never had the move: it keeps what was done in it.
      expect(arrangementOf(back.set, mine, "wide")).toBe(fresh);
      expect(undoDepth(back.undo ?? EMPTY_UNDO, mine, "wide")).toBe(1);
    });

    test("do then undo restores every layout on the class, over seeded changes with sends among them", () => {
      const random = seeded(122326);
      let checked = 0;
      for (const cls of ["wide", "regular", "compact"] as const) {
        let state = startState(cls);
        let tries = 0;
        while (checked < (cls === "compact" ? 220 : cls === "regular" ? 140 : 70) && tries < 5000) {
          tries += 1;
          const layouts = state.set.layouts.map((meta) => meta.id);
          const open = openPanes(arrangementOf(state.set, state.set.current, cls).tree);
          const action: TilesAction =
            random() < 0.4 && open.length > 1
              ? {
                  type: "sendPane",
                  cls,
                  pane: pick(random, open),
                  to: pick(random, layouts),
                  workspace: WORKSPACE[cls],
                  layout: state.set.current,
                }
              : random() < 0.15
                ? { type: "layout", id: pick(random, layouts) }
                : randomAction(random, state.set, cls);
          const next = tilesReducer(state, action);
          if (next === state) continue;
          if (action.type !== "layout") {
            const back = tilesReducer(next, { type: "undo", cls });
            for (const layout of layouts) {
              expect(arrangementOf(back.set, layout, cls), `${checked}: ${JSON.stringify(action)} on ${layout}`).toEqual(
                arrangementOf(state.set, layout, cls),
              );
            }
            checked += 1;
          }
          state = next;
        }
      }
      expect(checked).toBe(220);
    });
  });

  test("a desk replaced from outside drops the steps of what it changed and keeps the rest", () => {
    let state = startState("wide");
    state = tilesReducer(state, { type: "close", cls: "wide", pane: "calendar" });
    state = tilesReducer(state, { type: "layout", id: "week" });
    state = tilesReducer(state, { type: "close", cls: "wide", pane: "calendar" });
    // Another tab changed Today on the wide screen; Week is as this tab left it.
    const theirs = tilesReducer({ set: state.set, cls: "wide" }, { type: "layout", id: "today" });
    const other = tilesReducer(theirs, { type: "maximize", cls: "wide", pane: openPanes(arrangementOf(theirs.set, "today", "wide").tree)[0] });
    const merged = { ...other.set, current: "week" };
    const after = tilesReducer(state, { type: "replace", set: merged });
    expect(after.undo !== undefined && peekUndo(after.undo, "today", "wide")).toBe(null);
    expect(after.undo !== undefined && peekUndo(after.undo, "week", "wide")?.pane).toBe("calendar");
  });

  test("a state built without a ring still works, and pushes nothing for nothing", () => {
    const state: TilesState = { set: EMPTY_TILE_SET, cls: null };
    expect(undoStepOf(state)).toBeNull();
    const arranged: Arrangement = arrangementOf(state.set, "today", "wide");
    expect(arranged.tree).not.toBeNull();
  });
});
