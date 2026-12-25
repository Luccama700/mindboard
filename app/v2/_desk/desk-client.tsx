"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";

import {
  arrangementOf,
  leafOf,
  leavesOf,
  propertyRules,
  setCurrent,
  type LayoutId,
  type PaneId,
  type ScreenClass,
  type TileSet,
} from "@/app/lib/v2/tiles";
import { mindKeyFor } from "@/app/lib/v2/mind/store";
import { DESK_COPY, deskLine } from "@/app/lib/v2/view/desk";
// Type only: the page loads the desk on the server and hands the plain shape
// down, so no source and no loader reaches the browser through here.
import type { DeskScreenData } from "@/app/lib/v2/view/desk-data";
import { ROOM_PARAM, type RoomStart } from "@/app/lib/v2/view/room";
import { openMindNote, putThoughtDown } from "@/app/actions/mind";
import { DayProvider } from "../_components/day-provider";
import { MindServerContext, type MindServer } from "../_components/mind/mind-server";
import { Announcer, type DeskSaid } from "./announcer";
import { DeskTabBar, DeskTopBar } from "./desk-bar";
import { DeskDataProvider } from "./desk-data-provider";
import { DeskNotes, DeskRail } from "./desk-rail";
import { DeskRoom } from "./desk-room";
import { measureWorkspace } from "./divider";
import { flipChange } from "./flip";
import type { PhoneSpot } from "./phone/destinations";
import { PhoneNav } from "./phone/phone-nav";
import { frameId, titleOf, type TiledClass } from "./pane-frame";
import { paneMenuItems } from "./pane-menu";
import { useSavedDesk } from "./persist";
import { useDockDrag } from "./use-dock-drag";
import { DESK_PATH, deskHref, deskKeep, layoutAsked, useTiles, type LayoutAction, type TilesAction } from "./use-tiles";
import type { LayoutUndo, OnLayout } from "./layout-menu";
import { LiveRefresh } from "./live-refresh";
import { undoLabel, undoneSentence } from "@/app/lib/v2/tiles/undo";
import type { OnArrange } from "./pane-list";
import { ZoneKeeper } from "./zone-note";
import { Workspace, deskStage, type WorkspaceActions } from "./workspace";

/**
 * Every name the geometry can write on the stage, registered once. It is in the
 * markup the server sends, so the first paint already computes each property
 * once on the stage instead of substituting its text into every frame.
 */
export const DESK_PROPERTY_RULES = propertyRules(["regular", "wide"]);

/** What the Mind may ask the server for. Handed down, so the board itself imports neither. */
const MIND_SERVER: MindServer = { openMindNote, putThoughtDown };

/** A layout's title on a desk, or its id when the desk no longer has it. */
function titleIn(set: TileSet, id: LayoutId): string {
  return set.layouts.find((meta) => meta.id === id)?.title ?? id;
}

/** What the live region says after a layout action the engine took. */
function layoutSentence(action: LayoutAction, before: TileSet, after: TileSet): string {
  const line = (template: string, set: TileSet, id: LayoutId) => deskLine(template, { layout: titleIn(set, id) });
  switch (action.type) {
    case "addLayout":
      return line(DESK_COPY.layoutMade, after, after.current);
    case "renameLayout":
      return line(DESK_COPY.layoutRenamed, after, action.id);
    case "removeLayout":
      return line(DESK_COPY.layoutRemoved, before, action.id);
    case "moveLayout": {
      const from = before.layouts.findIndex((meta) => meta.id === action.id);
      return line(action.to < from ? DESK_COPY.layoutMovedUp : DESK_COPY.layoutMovedDown, after, action.id);
    }
    case "hideLayout":
      return line(action.hidden ? DESK_COPY.layoutHidden : DESK_COPY.layoutShown, after, action.id);
    case "resetLayout":
      return line(DESK_COPY.layoutReset, after, action.id);
  }
}

/** What the live region says after a change from the phone's list of panes. */
function arrangeSentence(action: TilesAction, before: TileSet): string {
  if (action.type === "moveTab") {
    const tree = arrangementOf(before, before.current, "compact").tree;
    const from = tree === null ? -1 : leavesOf(tree).flatMap((leaf) => leaf.tabs).indexOf(action.pane);
    return deskLine(action.to < from ? DESK_COPY.paneMovedUp : DESK_COPY.paneMovedDown, {
      pane: titleOf(action.pane),
    });
  }
  if (action.type === "close") return deskLine(DESK_COPY.paneHidden, { pane: titleOf(action.pane) });
  if (action.type === "open") return deskLine(DESK_COPY.paneShown, { pane: titleOf(action.pane) });
  return "";
}

function isTiled(cls: ScreenClass | null): cls is TiledClass {
  return cls === "regular" || cls === "wide";
}

/**
 * Whether an element is still where a keyboard can be: in the document, not
 * inside anything inert or hidden, and drawn on this class (every element that
 * is drawn for some classes only says which in `data-in`).
 */
function reachable(element: HTMLElement | null, cls: ScreenClass): element is HTMLElement {
  if (element === null || !element.isConnected) return false;
  if (element.closest("[inert], [hidden]") !== null) return false;
  for (let at: HTMLElement | null = element; at !== null; at = at.parentElement) {
    const within = at.getAttribute("data-in");
    if (within !== null && !within.split(" ").includes(cls)) return false;
  }
  return true;
}

/**
 * What takes the focus for a pane: the tab in front of its leaf on this class,
 * when it shares the leaf, or else its own scroller, which is named by its title.
 * On the phone, the bottom bar's tab.
 */
function paneTarget(pane: PaneId, cls: ScreenClass): HTMLElement | null {
  if (cls === "compact") {
    return document.querySelector<HTMLElement>(`.v2-desk-bar [role="tab"][data-tab="${pane}"]`);
  }
  const frame = document.getElementById(frameId(pane));
  if (frame === null) return null;
  const strip = frame.querySelector<HTMLElement>(`.v2-frame-tabs[data-in~="${cls}"]`);
  const tab = strip?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]') ?? null;
  return tab ?? frame.querySelector<HTMLElement>(".v2-pane-body");
}

/** A pane's menu button: where the focus follows a pane the pane menu or a drop moved. */
function menuButtonOf(pane: PaneId): HTMLElement | null {
  const frame = document.getElementById(frameId(pane));
  return frame?.querySelector<HTMLElement>(":scope > header .v2-frame-menu-button") ?? null;
}

/**
 * Where the focus goes when the pane an action moved is not drawn here any
 * more (closed, or moved to another layout): the menu button of the pane the
 * engine focuses, else that pane's own target.
 */
function engineFocusTarget(next: TileSet, on: ScreenClass): HTMLElement | null {
  const arrangement = arrangementOf(next, next.current, on);
  const focused = arrangement.focus ?? leavesOf(arrangement.tree)[0]?.active;
  if (focused === undefined) return null;
  const target = menuButtonOf(focused);
  return reachable(target, on) ? target : paneTarget(focused, on);
}

/**
 * The address the desk writes for a layout. It keeps an ask for room view that
 * is in the address now, so a TV opened with `?room=1` is still in room view
 * when its browser loads the page again.
 */
function addressOf(...where: Parameters<typeof deskHref>): string {
  const asked = new URLSearchParams(window.location.search).get(ROOM_PARAM) === "1";
  return asked ? `${deskHref(...where)}&${ROOM_PARAM}=1` : deskHref(...where);
}

interface DeskProps {
  data: DeskScreenData;
  /** The set the server drew, its current layout the one the address asked for. */
  initial: TileSet;
  /** The request's `date`, when it is the day that was planned; every link carries it. */
  date: string | null;
  /** The week on screen, when the request asked for one the calendar used; the layout links carry it. */
  week?: string | null;
  /** The layout the server draws for an address with no usable `layout`. */
  home?: LayoutId;
  /** Whether the page starts in room view (view/room.ts). */
  room?: RoomStart;
  /** The data is an account's own: it is read again while the desk is open (live-refresh.tsx). */
  live?: boolean;
}

/**
 * One desk per account. An open tab reads itself again, and by then somebody
 * else may have signed in from another one: what the last person pressed, and
 * every sentence that names their things, belongs to a desk that is gone.
 */
export function DeskClient(props: DeskProps) {
  return <Desk key={props.data.account ?? ""} {...props} />;
}

/**
 * The desk: one workspace of tiled panes, in whichever of its layouts the
 * address names.
 *
 * ITS OWN ROOT. `.v2-desk` sits directly in the v2 root and never inside a
 * `.v2-shell`: the classic page's rules reach every list under one.
 *
 * ONE PAGE, EVERY LAYOUT. A layout's anchor opens it here, in the browser: the
 * reducer, then `pushState`, which Next keeps in step with its router, so
 * nothing is asked of the server and no pane is mounted again. Back and Forward
 * come back as `popstate`, read the same way: an address with no usable layout
 * is the layout the server draws for one, as the page worked it out when the
 * desk was first loaded (`home`), not whatever a later render was handed.
 * Without script the anchor is an ordinary link and the server draws that
 * layout.
 *
 * EVERY CHANGE IS ONE ACTION, AND THEN FOCUS AND ONE SENTENCE. A press in a
 * frame or on the rail dispatches, waits for the commit (`flushSync`), and then
 * puts the focus where it can be: on the control that was pressed when it is
 * still there to be reached, and otherwise on the front tab of the pane the
 * engine says has the focus. The live region says what happened.
 *
 * SAVED AS IT CHANGES. The whole set goes to this browser's storage and the
 * open layout to a cookie the server paints the first frame from (persist.ts).
 *
 * The day is keyed on the planned day, as on Today: a calendar link on the same
 * day keeps every press, and another planned day starts the day again. The
 * tiles live above it, so a new day keeps the layout.
 */
function Desk({ data, initial, date, week = null, home, room, live = false }: DeskProps) {
  const { set, cls, undo, dispatch } = useTiles(initial);
  const layout = set.current;
  const stage = useMemo(() => deskStage(set, layout), [set, layout]);
  const keep = useMemo(() => deskKeep(layout, date), [layout, date]);
  const [fallback] = useState(home ?? initial.current);
  const stageRef = useRef<HTMLDivElement>(null);
  const [said, setSaid] = useState<DeskSaid | null>(null);

  // The set as last committed, for what happens right after a commit.
  const latest = useRef(set);
  useLayoutEffect(() => {
    latest.current = set;
  });

  // A change a person makes glides (flip.ts), on the class on screen as last
  // committed. A change of class, the saved desk loading and a divider's ratio
  // are dispatched directly and never come here.
  const shownClass = useRef(cls);
  useLayoutEffect(() => {
    shownClass.current = cls;
  });
  const glide = useCallback(
    (change: () => void) => flipChange(stageRef.current, shownClass.current, change),
    [],
  );

  // What the save said while an action was being committed: it is said after
  // the action's own sentence, in the same breath, so neither hides the other.
  const notice = useRef<string | null>(null);
  const say = useCallback((text: string) => {
    const extra = notice.current;
    notice.current = null;
    setSaid({ text: extra === null ? text : `${text} ${extra}` });
  }, []);
  const tooBig = useCallback(() => {
    notice.current = DESK_COPY.savedHereOnly;
    setSaid({ text: DESK_COPY.savedHereOnly });
  }, []);
  // The Mind's sentences (workspace.tsx): said like the desk's own, and a
  // clear (room view, which may hide the card the last one named) drops it.
  const mindSaid = useCallback(
    (text: string | null) => {
      if (text === null) setSaid(null);
      else say(text);
    },
    [say],
  );
  useSavedDesk(set, dispatch, tooBig, (sentence) => { notice.current = sentence; setSaid({ text: sentence }); });

  /**
   * One action, committed before anything else happens, so the focus can be
   * put on what is there now: the pressed control when it can still be
   * reached, then `fallback` when the caller knows better (a row of a list),
   * then the front tab of the pane the engine says has the focus. When the
   * layout on screen changed with it (a layout made, deleted or hidden), the
   * address follows: a new layout is a new entry in the history, the others
   * replace the one there. Answers the set it committed, or null when the
   * engine refused it.
   */
  const commit = useCallback(
    (
      action: TilesAction,
      pressed: HTMLElement | null,
      on: ScreenClass,
      fallback?: (after: TileSet) => HTMLElement | null,
    ): TileSet | null => {
      const before = latest.current;
      notice.current = null;
      glide(() => flushSync(() => dispatch(action)));
      const after = latest.current;
      if (after.current !== before.current) {
        const href = addressOf(after.current, date, week);
        if (action.type === "addLayout") window.history.pushState(null, "", href);
        else window.history.replaceState(null, "", href);
      }
      if (reachable(pressed, on)) {
        if (document.activeElement !== pressed) pressed.focus();
      } else if (fallback !== undefined) {
        fallback(after)?.focus();
      } else {
        const arrangement = arrangementOf(after, after.current, on);
        const pane = arrangement.focus ?? leavesOf(arrangement.tree)[0]?.active;
        if (pane !== undefined) paneTarget(pane, on)?.focus();
      }
      return after === before ? null : after;
    },
    [dispatch, glide, date, week],
  );

  // Drag to dock (use-dock-drag.ts): it reads the desk as last committed, and a
  // drop is one `move` through `commit`, so it glides like a pick from the menu
  // and the focus follows the pane to its menu button.
  const dock = useDockDrag({
    stage: stageRef,
    layout,
    cls,
    now: () => ({ set: latest.current, cls: shownClass.current }),
    onDrop: (target) => {
      const on = target.action.cls;
      const after = commit(target.action, menuButtonOf(target.action.pane), on, (next) => engineFocusTarget(next, on));
      if (after !== null) say(target.said);
    },
  });

  const actions = useMemo<WorkspaceActions>(
    () => ({
      onTab: (on, pane, pressed) => {
        commit({ type: "tab", cls: on, pane }, pressed, on);
      },
      onClose: (on, pane, pressed) => {
        if (commit({ type: "close", cls: on, pane }, pressed, on) !== null) {
          say(deskLine(DESK_COPY.paneClosed, { pane: titleOf(pane) }));
        }
      },
      onMaximize: (on, pane, pressed) => {
        const after = commit({ type: "maximize", cls: on, pane }, pressed, on);
        if (after === null) return;
        const filled = arrangementOf(after, after.current, on).maximized === pane;
        say(deskLine(filled ? DESK_COPY.paneMaximized : DESK_COPY.paneRestored, { pane: titleOf(pane) }));
      },
      // The pane menu (tiled classes only): what it offers is worked out from
      // the desk as it is when it opens, on the workspace the browser
      // computed. A pick is one action; the focus follows the pane to its menu
      // button, or goes to the one of the pane the engine focuses when the
      // pane has left (closed, or moved to another layout).
      menuItems: (on, pane) =>
        isTiled(on) ? paneMenuItems(latest.current, on, pane, measureWorkspace(stageRef.current, on)) : [],
      onMenu: (on, _pane, item, button) => {
        const after = commit(item.action, button, on, (next) => engineFocusTarget(next, on));
        if (after !== null) say(item.said);
      },
      onDragStart: dock.start,
      onRatio: (on, splitId, ratio, size, layout) => dispatch({ type: "ratio", cls: on, splitId, ratio, size, layout }),
      onEqualize: (on, splitId, layout) => dispatch({ type: "equalize", cls: on, splitId, layout }),
    }),
    [commit, dispatch, say, dock.start],
  );

  /**
   * A pane on the rail. Open in the layout on screen: brought to the front and
   * given the focus. Closed: opened by the engine on the workspace the browser
   * computed, where it was before, and the focus stays on the rail.
   */
  const onPane = useCallback(
    (pane: PaneId, pressed: HTMLElement) => {
      if (!isTiled(cls)) return;
      const arrangement = arrangementOf(set, set.current, cls);
      if (leafOf(arrangement.tree, pane) !== null) {
        glide(() => flushSync(() => dispatch({ type: "tab", cls, pane })));
        paneTarget(pane, cls)?.focus();
        return;
      }
      const workspace = measureWorkspace(stageRef.current, cls);
      if (workspace === null) return;
      if (commit({ type: "open", cls, pane, workspace }, pressed, cls) !== null) {
        say(deskLine(DESK_COPY.paneOpened, { pane: titleOf(pane) }));
      }
    },
    [cls, set, dispatch, glide, commit, say],
  );

  /** The rail's and the sheet's layout actions: one engine call, the focus, one sentence. */
  const onLayout = useCallback<OnLayout>(
    (action, pressed, fallback) => {
      const before = latest.current;
      const after = commit(action, pressed, cls ?? "regular", fallback);
      if (after !== null) say(layoutSentence(action, before, after));
      return after;
    },
    [cls, commit, say],
  );

  /**
   * Undo, from the rail or the phone's sheet: the newest step of the layout and
   * class on screen put back, the focus kept on the button while there is more
   * to undo, and one sentence saying what was taken back.
   */
  const onUndo = useCallback(
    (pressed: HTMLElement) => {
      if (undo === null || cls === null) return;
      if (commit({ type: "undo", cls, layout }, pressed, cls) !== null) say(undoneSentence(undo));
    },
    [undo, cls, layout, commit, say],
  );
  const undoControl = useMemo<LayoutUndo | null>(
    () => (undo === null ? null : { label: undoLabel(undo), onUndo }),
    [undo, onUndo],
  );

  /** The phone's list of panes: one engine call on the phone's arrangement, the focus, one sentence. */
  const onArrange = useCallback<OnArrange>(
    (action, pressed, fallback) => {
      const before = latest.current;
      if (commit(action, pressed, "compact", () => fallback()) !== null) {
        say(arrangeSentence(action, before));
      }
    },
    [commit, say],
  );

  const openLayout = useCallback(
    (id: LayoutId) => {
      // A layout already on screen, hidden, or not on the desk: nothing to push.
      if (setCurrent(set, id) === set) return;
      glide(() => flushSync(() => dispatch({ type: "layout", id })));
      window.history.pushState(null, "", addressOf(id, date, week));
    },
    [set, date, week, dispatch, glide],
  );

  const showTab = useCallback(
    (pane: PaneId) => glide(() => flushSync(() => dispatch({ type: "tab", cls: "compact", pane }))),
    [dispatch, glide],
  );

  /** The phone's bottom bar and its next card: a view, then the pane asked for in front of it. */
  const onSpot = useCallback(
    (spot: PhoneSpot) => {
      openLayout(spot.layout);
      if (spot.pane !== null) showTab(spot.pane);
    },
    [openLayout, showTab],
  );

  // Back and Forward. An address without a usable layout is the one the server
  // draws for it.
  useEffect(() => {
    const onPop = () => {
      if (window.location.pathname !== DESK_PATH) return;
      const id = layoutAsked(window.location.search, set, fallback);
      glide(() => flushSync(() => dispatch({ type: "layout", id })));
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [set, fallback, dispatch, glide]);

  return (
    <>
      <style>{DESK_PROPERTY_RULES}</style>
      {live && <LiveRefresh readAt={data.today.input.now} />}
      {live && <ZoneKeeper zone={data.today.input.rules.timeZone} at={data.today.input.now} />}
      <DeskDataProvider data={data} keep={keep}>
        <DayProvider key={`${data.today.input.date} ${data.today.input.rules.timeZone}`} data={data.today}>
          <DeskRoom layout={layout} start={room}>
            {/* The page's one h1, read and not seen: each frame's h2 sits under it. */}
            <h1
              className="v2-hidden"
              // Where this desk's own board is kept: the colours panel lists its places (look-places.ts).
              data-mind-key={data.mind === null ? undefined : mindKeyFor(data.mind)}
            >
              {deskLine(DESK_COPY.deskTitle, { layout: titleIn(set, layout) })}
            </h1>
            <DeskTopBar set={set} cls={cls} date={date} week={week} onOpen={openLayout} onLayout={onLayout} undo={undoControl} />
            <DeskRail
              set={set}
              stage={stage}
              cls={cls}
              date={date}
              week={week}
              onOpen={openLayout}
              onPane={onPane}
              onLayout={onLayout}
              undo={undoControl}
            />
            <DeskNotes where="compact" />
            <MindServerContext.Provider value={MIND_SERVER}>
              <Workspace set={set} stage={stage} cls={cls} stageRef={stageRef} actions={actions} onMindSaid={mindSaid} onSpot={onSpot} />
            </MindServerContext.Provider>
            <DeskTabBar
              tabs={stage.compact.tabs}
              active={stage.compact.active}
              onTab={showTab}
              onArrange={onArrange}
            />
            <PhoneNav set={set} front={stage.compact.active} date={date} week={week} onSpot={onSpot} />
            <Announcer desk={said} />
          </DeskRoom>
        </DayProvider>
      </DeskDataProvider>
    </>
  );
}
