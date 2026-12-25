"use client";

import { useMemo, type ReactNode } from "react";

import type { LayoutId } from "@/app/lib/v2/tiles";
import { ROOM_PARAM, type RoomStart } from "@/app/lib/v2/view/room";

import "../room.css";
import { DayShown, useDay } from "../_components/day-provider";
import { MindProvider, useMind } from "../_components/mind/context";
import { maskDay, maskDesk, roomPrivacy } from "../_components/mind/room-mask";
import { useBoardKnown, useMindSetView } from "../_components/mind/use-mind-board";
import { DeskDataProvider, useDeskData, useDeskKeep, useDeskPath } from "./desk-data-provider";

/**
 * The desk's own element, with room view around everything in it: the rail and
 * the live region as well as the workspace, which is why the Mind's provider is
 * here and the workspace only joins it.
 *
 * `data-room` is on the element from the server's first frame when the page was
 * asked to start in room view (room.css sizes the type from it).
 */
export function DeskRoom({ layout, start, children }: { layout: LayoutId; start?: RoomStart; children: ReactNode }) {
  return (
    <MindProvider initialRoom={start?.saved} askedRoom={start?.asked}>
      <DeskElement layout={layout}>{children}</DeskElement>
    </MindProvider>
  );
}

function DeskElement({ layout, children }: { layout: LayoutId; children: ReactNode }) {
  const { room } = useMind();
  return (
    <div className="v2-desk" data-layout={layout} data-room={room ? "" : undefined}>
      <RoomVeil>{children}</RoomVeil>
    </div>
  );
}

/**
 * Hands everything below it the desk and the day as room view may show them
 * (room-mask.ts), or as they came. The same two providers either way, so
 * turning room view on or off never mounts a pane again.
 *
 * Until this browser's board has been read (on the server, and in the render
 * that agrees with it), and when what is saved is no board this build can read,
 * nobody knows which regions the person made private, so room view names
 * nothing at all.
 */
function RoomVeil({ children }: { children: ReactNode }) {
  const { room, roomAsked } = useMind();
  const desk = useDeskData();
  const kept = useDeskKeep();
  // A week's link carries the address's own ask for room view, as a layout's does.
  const keep = useMemo(() => (roomAsked ? { ...kept, [ROOM_PARAM]: "1" } : kept), [kept, roomAsked]);
  const basePath = useDeskPath();
  const day = useDay();
  const set = useMindSetView(desk.mind);
  const known = useBoardKnown(desk.mind);
  const privacy = useMemo(
    () => (room ? roomPrivacy(known ? set : null, desk.mind, desk.today.tags, desk.today.groupIds) : null),
    [room, known, set, desk],
  );
  const shownDesk = useMemo(() => (privacy === null ? desk : maskDesk(desk, privacy)), [privacy, desk]);
  const shownDay = useMemo(() => (privacy === null ? day : maskDay(day, privacy)), [privacy, day]);
  return (
    <DeskDataProvider data={shownDesk} keep={keep} basePath={basePath}>
      <DayShown value={shownDay}>{children}</DayShown>
    </DeskDataProvider>
  );
}
