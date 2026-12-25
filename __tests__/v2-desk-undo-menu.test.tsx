// The Layout menu's Undo control (layout-menu.tsx), driven by the reducer's
// own ring through useTiles, the way the desk will hand it over.
//
// This pins the two ends on their own; v2-desk-undo-hookup.test.ts pins the
// desk itself (desk-client.tsx, the rail and the phone's sheet) joining them.

import { useCallback, useEffect } from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, test } from "vitest";

import { EMPTY_TILE_SET as NEW_DESK, arrangementOf, openPanes, type TileSet } from "@/app/lib/v2/tiles";
import { undoLabel, undoneSentence } from "@/app/lib/v2/tiles/undo";
import { LayoutMenu, type LayoutUndo, type OnLayout } from "@/app/v2/_desk/layout-menu";
import { useTiles, type TilesAction } from "@/app/v2/_desk/use-tiles";

// These tests drive the tile engine on a desk that opens on Today, as every
// desk did before the Mind layout came on (Task G). The Mind layout is on the
// rail here too; which layout a NEW desk opens on is pinned in
// v2-mind-spine.test.ts.
const EMPTY_TILE_SET = Object.freeze({ ...NEW_DESK, current: "today" }) as typeof NEW_DESK;

afterEach(cleanup);

const NO_LAYOUT: OnLayout = () => null;

const said: string[] = [];
let latest: { set: TileSet; dispatch(action: TilesAction): void } | null = null;

function Harness({ where }: { where: "rail" | "sheet" }) {
  const { set, cls, undo, dispatch } = useTiles(EMPTY_TILE_SET);
  useEffect(() => {
    latest = { set, dispatch };
  });
  const onUndo = useCallback(() => {
    if (undo === null || cls === null) return;
    dispatch({ type: "undo", cls, layout: set.current });
    said.push(undoneSentence(undo));
  }, [undo, cls, dispatch, set]);
  const control: LayoutUndo | null = undo === null ? null : { label: undoLabel(undo), onUndo };
  return <LayoutMenu set={set} cls={cls} where={where} links={<ul />} onLayout={NO_LAYOUT} undo={control} />;
}

describe("Undo in the Layout menu", () => {
  test("absent until there is a change, then names it, and a press takes it back", () => {
    said.length = 0;
    render(<Harness where="rail" />);
    // jsdom has no matchMedia, so the class is set by hand, as the browser would.
    act(() => latest?.dispatch({ type: "class", cls: "regular" }));
    expect(screen.queryByText(/^Undo:/)).toBeNull();

    const before = arrangementOf(latest!.set, "today", "regular");
    act(() => latest?.dispatch({ type: "close", cls: "regular", pane: "calendar" }));
    const button = screen.getByRole("button", { name: "Undo: closed Calendar" });
    expect(openPanes(arrangementOf(latest!.set, "today", "regular").tree)).not.toContain("calendar");

    fireEvent.click(button);
    expect(arrangementOf(latest!.set, "today", "regular")).toEqual(before);
    expect(said).toEqual(["Undone: closed Calendar."]);
    expect(screen.queryByText(/^Undo:/)).toBeNull();
  });

  test("stays at hand while the layouts are being edited, in the sheet too", () => {
    render(<Harness where="sheet" />);
    act(() => latest?.dispatch({ type: "class", cls: "compact" }));
    const open = openPanes(arrangementOf(latest!.set, "today", "compact").tree);
    act(() => latest?.dispatch({ type: "moveTab", cls: "compact", pane: open[0], to: 1 }));
    fireEvent.click(screen.getByRole("button", { expanded: false }));
    expect(screen.getByRole("button", { name: /^Undo: reordered / })).toBeTruthy();
  });

  test("a menu given no undo draws none", () => {
    render(<LayoutMenu set={EMPTY_TILE_SET} cls="regular" where="rail" links={<ul />} onLayout={NO_LAYOUT} />);
    expect(document.querySelector('[data-part="undo"]')).toBeNull();
  });
});
