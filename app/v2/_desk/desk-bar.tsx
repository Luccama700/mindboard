"use client";

import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";

import type { LayoutId, PaneId, ScreenClass, TileSet } from "@/app/lib/v2/tiles";
import { DESK_COPY } from "@/app/lib/v2/view/desk";
import { AppearanceTrigger } from "../_components/appearance-root";
import { LayoutLinks } from "./desk-rail";
import { LayoutMenu, type LayoutUndo, type OnLayout } from "./layout-menu";
import { OldAppLink } from "./old-app-link";
import { frameId, shortOf, titleOf } from "./pane-frame";
import { PaneList, type OnArrange } from "./pane-list";

// The phone's two bars, under 1024px. They follow the phone bar of Today and
// Week: the card's surface with a hairline, 52px of row, the display face, the
// quiet ink, and the accent's mark on the one that is current. Nothing slides.

/** The phone's list of layouts, opened from the top bar. */
const LAYOUT_LIST_ID = "v2-desk-layout-list";

/**
 * The top bar: the layout on screen, as a button that opens the list of
 * layouts (the same anchors and the same way to manage them as the rail), and
 * the way in to the appearance panel the phone header has on Today.
 */
export function DeskTopBar({
  set,
  cls = null,
  date,
  week = null,
  onOpen,
  onLayout,
  undo = null,
}: {
  set: TileSet;
  cls?: ScreenClass | null;
  date: string | null;
  week?: string | null;
  onOpen(layout: LayoutId): void;
  onLayout?: OnLayout;
  /** What Undo would take back on the layout on screen: shown at the top of the layouts. */
  undo?: LayoutUndo | null;
}) {
  const [open, setOpen] = useState(false);
  const bar = useRef<HTMLElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const title = set.layouts.find((meta) => meta.id === set.current)?.title ?? "";

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== "Escape" || !open) return;
    event.preventDefault();
    setOpen(false);
    button.current?.focus();
  };

  // A press anywhere outside the bar closes the list. Focus is left where the
  // press put it: that is where the user went.
  useEffect(() => {
    if (!open) return;
    const onPress = (event: Event) => {
      if (event.target instanceof Node && bar.current?.contains(event.target)) return;
      setOpen(false);
    };
    document.addEventListener("pointerdown", onPress);
    return () => document.removeEventListener("pointerdown", onPress);
  }, [open]);

  return (
    <header ref={bar} className="v2-desk-top" onKeyDown={onKeyDown}>
      <button
        ref={button}
        type="button"
        className="v2-desk-switch"
        aria-expanded={open}
        aria-controls={LAYOUT_LIST_ID}
        onClick={() => setOpen((was) => !was)}
      >
        <span className="v2-hidden">{DESK_COPY.layoutButton}: </span>
        <span>{title}</span>
        <span className="v2-desk-chev" aria-hidden="true" />
      </button>
      <OldAppLink />
      <AppearanceTrigger variant="header" />
      <div id={LAYOUT_LIST_ID} className="v2-desk-menu" hidden={!open}>
        <LayoutMenu
          set={set}
          cls={cls}
          where="sheet"
          onLayout={onLayout ?? NO_LAYOUT}
          undo={undo}
          links={
            <LayoutLinks
              className="v2-desk-menu-links"
              set={set}
              date={date}
              week={week}
              onOpen={(layout) => {
                // The anchor that was pressed is about to be hidden with the
                // list, so the focus goes back to the button that opened it, as
                // Escape does.
                setOpen(false);
                button.current?.focus();
                onOpen(layout);
              }}
            />
          }
        />
      </div>
    </header>
  );
}

/** A bar drawn with nothing to answer its actions (a test) changes nothing. */
const NO_LAYOUT: OnLayout = () => null;
const NO_ARRANGE: OnArrange = () => {};

/**
 * How many of the leaf's tabs the bottom bar draws before the rest go under
 * More. Four short names, More and Arrange fit a 390px phone; a fifth tab
 * pushed Arrange over the last one.
 */
export const BAR_TABS = 4;

/**
 * The bar's own words. They belong with DESK_COPY (app/lib/v2/view/desk.ts),
 * which is outside this lane; the lead moves them there at merge.
 */
export const BAR_COPY = {
  /** The button that lists the tabs past the ones drawn: how many. The phone's bottom bar has the one More. */
  more: (count: number) => `+${count}`,
  /** Its name as it is read. */
  moreName: "More panes in this layout",
} as const;

/** The list under More. */
const MORE_LIST_ID = "v2-desk-more-list";

/**
 * The tabs the bar draws, and the ones More holds, in the leaf's order: the
 * first `fit` (at most four) are drawn, the rest go under More. The pane in
 * front is never drawn as an extra tab: a fifth tab pushed Arrange off a 390px
 * phone. When it is under More, More carries its mark instead.
 */
export function barSplit(tabs: readonly PaneId[], fit: number = BAR_TABS) {
  const count = Math.max(1, Math.min(BAR_TABS, Math.floor(fit)));
  return { shown: tabs.slice(0, count), more: tabs.slice(count) };
}

/**
 * One step of fitting the bar to its width: while the strip is wider than the
 * space it has, one tab fewer is drawn (it goes under More), down to one. It
 * never grows here; a new width or a new leaf starts again from four.
 */
export function nextBarFit(fit: number, strip: { scrollWidth: number; clientWidth: number }): number {
  return strip.scrollWidth > strip.clientWidth && fit > 1 ? fit - 1 : fit;
}

/**
 * The bottom bar: the tabs of the phone's one leaf, in order, the one in front
 * marked. At most four are drawn, and fewer when their names are too wide for
 * the phone (Money's are), then More with the rest, then the list that
 * arranges them (pane-list.tsx). All three are in one strip; the bar measures
 * it after drawing and moves tabs under More until the strip fits, so Arrange
 * is always on screen and nothing is drawn over a tab. A press shows that
 * pane, through the engine (`activateTab`, the reducer's `tab` action on the
 * compact class); the arrow keys, Home and End move along every tab of the
 * leaf, those under More too: the focus then goes to More, which is marked
 * while the pane in front is one of its own.
 */
export function DeskTabBar({
  tabs,
  active,
  onTab,
  onArrange,
}: {
  tabs: readonly PaneId[];
  active: PaneId | null;
  onTab(pane: PaneId): void;
  onArrange?: OnArrange;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const strip = useRef<HTMLDivElement>(null);
  const moreWrap = useRef<HTMLDivElement>(null);
  const moreButton = useRef<HTMLButtonElement>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  const leaf = tabs.join(" ");
  /**
   * How many tabs fit, for this leaf at this width. `round` counts the times
   * the fit started again, so a new width is measured even at four.
   */
  const [fit, setFit] = useState({ leaf, count: BAR_TABS, round: 0 });
  // A new leaf (a pane closed, another layout) starts again from four. Set
  // while rendering, as React allows for state that follows a prop.
  if (fit.leaf !== leaf) setFit({ leaf, count: BAR_TABS, round: fit.round + 1 });
  const { shown, more } = barSplit(tabs, fit.leaf === leaf ? fit.count : BAR_TABS);
  const moreHolds = more.length > 0;
  const frontInMore = active !== null && more.includes(active);
  /** The strip's width when it was last measured: only a change starts the fit again. */
  const measuredWidth = useRef<number | null>(null);

  // After every draw, before it is painted: one tab fewer while the strip is
  // too wide. Each step draws again, so this runs until it fits.
  useLayoutEffect(() => {
    const box = scroller.current;
    if (box === null) return;
    measuredWidth.current = box.clientWidth;
    const next = nextBarFit(fit.count, box);
    if (next !== fit.count) setFit((was) => ({ ...was, count: next }));
  }, [leaf, fit.count, fit.round]);

  // A new width (the phone turned, the window resized) or the display face
  // arriving changes what fits: start again from four, and the step above
  // takes tabs off again if it has to.
  useEffect(() => {
    const box = scroller.current;
    if (box === null) return;
    const again = () => setFit((was) => ({ leaf: was.leaf, count: BAR_TABS, round: was.round + 1 }));
    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver === "function") {
      observer = new ResizeObserver(() => {
        if (box.clientWidth === measuredWidth.current) return;
        measuredWidth.current = box.clientWidth;
        again();
      });
      observer.observe(box);
    }
    let live = true;
    void document.fonts?.ready.then(() => {
      if (live) again();
    });
    return () => {
      live = false;
      observer?.disconnect();
    };
  }, []);

  const tabOf = (pane: PaneId) => strip.current?.querySelector<HTMLElement>(`[data-tab="${pane}"]`) ?? null;

  // A press anywhere outside More closes its list, as the other lists do.
  useEffect(() => {
    if (!moreOpen) return;
    const onPress = (event: Event) => {
      if (event.target instanceof Node && moreWrap.current?.contains(event.target)) return;
      setMoreOpen(false);
    };
    document.addEventListener("pointerdown", onPress);
    return () => document.removeEventListener("pointerdown", onPress);
  }, [moreOpen]);

  // Nothing left to hold (a pane hidden, the layout changed): the list goes
  // too, and does not come back open when More does. Set while rendering, as
  // React allows for state that follows a prop.
  if (!moreHolds && moreOpen) setMoreOpen(false);

  /** The arrow keys, Home and End, from a tab or from More while it holds the front pane. */
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, from: PaneId) => {
    const at = tabs.indexOf(from);
    if (at < 0) return;
    let to = -1;
    if (event.key === "ArrowRight") to = (at + 1) % tabs.length;
    else if (event.key === "ArrowLeft") to = (at - 1 + tabs.length) % tabs.length;
    else if (event.key === "Home") to = 0;
    else if (event.key === "End") to = tabs.length - 1;
    if (to < 0) return;
    event.preventDefault();
    const pane = tabs[to];
    onTab(pane);
    // A drawn tab takes the focus; a pane under More gives it to More.
    (tabOf(pane) ?? moreButton.current)?.focus();
  };

  const onMoreKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== "Escape" || !moreOpen) return;
    event.preventDefault();
    setMoreOpen(false);
    moreButton.current?.focus();
  };

  /** The tablist's one stop: the front tab, or the first when the front pane is under More. */
  const stop = frontInMore || active === null || !shown.includes(active) ? shown[0] : active;

  return (
    <div className="v2-desk-bar">
      <div ref={scroller} className="v2-desk-bar-scroll">
        <div ref={strip} className="v2-desk-bar-tabs" role="tablist" aria-label={DESK_COPY.bar}>
          {shown.map((pane) => (
            <button
              key={pane}
              type="button"
              role="tab"
              data-tab={pane}
              aria-selected={pane === active}
              aria-controls={frameId(pane)}
              tabIndex={pane === stop ? 0 : -1}
              onClick={() => onTab(pane)}
              onKeyDown={(event) => onKeyDown(event, pane)}
            >
              {shortOf(pane)}
            </button>
          ))}
        </div>
        {moreHolds && (
          <div ref={moreWrap} className="v2-desk-more" onKeyDown={onMoreKeyDown}>
            <button
              ref={moreButton}
              type="button"
              className="v2-desk-more-toggle"
              aria-expanded={moreOpen}
              aria-controls={MORE_LIST_ID}
              aria-label={BAR_COPY.moreName}
              aria-current={frontInMore ? "true" : undefined}
              onClick={() => setMoreOpen((was) => !was)}
              onKeyDown={(event) => {
                if (frontInMore && active !== null) onKeyDown(event, active);
              }}
            >
              {BAR_COPY.more(more.length)}
            </button>
            <div id={MORE_LIST_ID} className="v2-desk-more-sheet" hidden={!moreOpen}>
              <ul>
                {more.map((pane) => (
                  <li key={pane}>
                    <button
                      type="button"
                      data-more={pane}
                      aria-current={pane === active ? "true" : undefined}
                      onClick={() => {
                        setMoreOpen(false);
                        moreButton.current?.focus();
                        onTab(pane);
                      }}
                    >
                      {titleOf(pane)}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        )}
        <PaneList tabs={tabs} onArrange={onArrange ?? NO_ARRANGE} />
      </div>
    </div>
  );
}
