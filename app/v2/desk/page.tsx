// The desk: one workspace of tiled panes, in the built in layouts of the same
// fifteen panes, on a big screen, a laptop and a phone.
//
// /v2/desk?layout=<id>, with `date` and `week` read as Today reads them. It
// opens on the desk the browser saved (its cookie: the rail and the open
// layout's arrangements, see app/lib/v2/tiles/cookie.ts), on the layout the
// address names when it names one the desk shows, and on the cookie's own open
// layout when it does not. A cookie that does not decode is the empty desk.
//
// It is gated exactly as Today is, and for the same reasons, which are written
// out at the top of app/v2/today/page.tsx and in app/lib/v2/source.ts: the gate
// decides synchronously, so a route that is switched off answers a real 404
// before anything streams; the loopback check is the first statement of the
// async child; and every read comes after it. It loads the WHOLE desk (the day,
// the quests, the money and the Mind of one request), because a pane reads its
// data from the desk's providers and never from a source of its own. A local
// snapshot holds no vault, so its desk's Mind is null and the pane says so.
//
// THE SIGNED IN DESK is the third source, and the only one production has. It
// has a child of its own (LiveScreen), whose first question is who is asking:
// `requireViewer` sends a visitor with no session to sign in and back, and the
// loader takes nothing but what it returns.

import { cookies } from "next/headers";
import { notFound, unstable_rethrow } from "next/navigation";
import type { Metadata } from "next";

import { sampleDesk } from "@/app/lib/v2/fixtures/sample-desk";
import { loadLiveDesk } from "@/app/lib/v2/live/desk";
import { loadLocalDesk } from "@/app/lib/v2/local/desk";
import { LocalSnapshotError } from "@/app/lib/v2/local/snapshot";
import { requireLoopback, screenSource, type DeskSource, type ScreenSource } from "@/app/lib/v2/source";
import { TILE_COOKIE, decodeTileCookie, setCurrent, type TileSet } from "@/app/lib/v2/tiles";
import { DESK_COPY } from "@/app/lib/v2/view/desk";
import type { DeskScreenData } from "@/app/lib/v2/view/desk-data";
import { ROOM_COOKIE, ROOM_PARAM, roomStart } from "@/app/lib/v2/view/room";
import { ZONE_COOKIE, realZone } from "@/app/lib/v2/view/zone";
import { requireViewer, type Viewer } from "@/app/lib/v2/viewer";
import { DeskNotice } from "../_components/desk-notice";
import { SnapshotError } from "../_components/snapshot-error";
import { DeskClient } from "../_desk/desk-client";

export const metadata: Metadata = {
  title: DESK_COPY.heading,
};

// The gate reads environment variables and the snapshot branch reads the clock,
// so this runs per request rather than once at build time.
export const dynamic = "force-dynamic";

// The signed in desk waits for Google and for the vault, each with its own limit
// (app/lib/v2/live/part.ts). This keeps the host from ending the request before
// those limits do, which would show an error page and not the parts that came.
export const maxDuration = 60;

type Search = Record<string, string | string[] | undefined>;

export default function DeskPage(props?: { searchParams?: Promise<Search> }) {
  const source = screenSource({
    V2_FIXTURES: process.env.V2_FIXTURES,
    V2_LOCAL_SNAPSHOT: process.env.V2_LOCAL_SNAPSHOT,
    VERCEL_ENV: process.env.VERCEL_ENV,
  }, "or-live");
  if (source === null) notFound();
  if (source.kind === "live") return <LiveScreen source={source} searchParams={props?.searchParams} />;

  return <DeskScreen source={source} searchParams={props?.searchParams} />;
}

/**
 * One parameter, as a string. A repeated parameter arrives as a list, which is
 * not any one value, so it is read as absent.
 */
function oneOf(value: string | string[] | undefined): string | null {
  return typeof value === "string" ? value : null;
}

/**
 * The desk the address asks for: the saved desk, opened on the layout named.
 * One it does not have, or a hidden one, is refused by the engine and the
 * desk's own current layout is drawn instead.
 */
function deskSet(saved: TileSet, layout: string | null): TileSet {
  return layout === null ? saved : setCurrent(saved, layout);
}

/**
 * The request's `date`, when it is the day that was planned: the one every link
 * on the desk carries back. A date the source ignored changed nothing, and is
 * not carried (Today's rule).
 */
function keptDate(date: string | null, data: DeskScreenData): string | null {
  return date !== null && date === data.today.input.date ? date : null;
}

/**
 * The request's `week`, as the Monday of the week on screen, when the calendar
 * showed the week it asked for. A week the source ignored (not a day, or one it
 * cannot speak for) changed nothing, and is not carried: the same rule as the
 * date's.
 */
function keptWeek(week: string | null, data: DeskScreenData): string | null {
  const calendar = data.today.calendar;
  if (week === null || calendar === null || !calendar.week.includes(week)) return null;
  return calendar.week[0];
}

/**
 * The desk, from whichever source the gate allowed. The loopback check is the
 * first thing in it: a request whose Host is not this machine gets no data at
 * all in snapshot mode.
 */
async function DeskScreen({
  source,
  searchParams,
}: {
  source: ScreenSource;
  searchParams?: Promise<Search>;
}) {
  await requireLoopback(source);
  const asked = searchParams === undefined ? {} : await searchParams;
  const layout = oneOf(asked.layout);
  const date = oneOf(asked.date);
  const week = oneOf(asked.week);
  // The browser's own picture of its desk; anything that does not decode is
  // the empty desk (decodeTileCookie never throws).
  const saved = decodeTileCookie((await cookies()).get(TILE_COOKIE)?.value);
  const initial = deskSet(saved, layout);
  const room = roomStart(oneOf(asked[ROOM_PARAM]), (await cookies()).get(ROOM_COOKIE)?.value);

  if (source.kind === "sample") {
    const data = sampleDesk(week);
    return (
      <DeskClient
        data={data}
        initial={initial}
        date={keptDate(date, data)}
        week={keptWeek(week, data)}
        home={saved.current}
        room={room}
      />
    );
  }

  const folder = await readFolder(source.dir, date, week);
  if (folder.data === undefined) return <SnapshotError message={folder.error} />;

  return (
    <DeskClient
      data={folder.data}
      initial={initial}
      date={keptDate(date, folder.data)}
      week={keptWeek(week, folder.data)}
      home={saved.current}
      room={room}
    />
  );
}

/**
 * The signed in account's own desk. Nothing is read before the check, and
 * nothing that is read is anybody's but the account the check returned.
 */
async function LiveScreen({
  source,
  searchParams,
}: {
  source: DeskSource;
  searchParams?: Promise<Search>;
}) {
  await requireLoopback(source);
  const asked = searchParams === undefined ? {} : await searchParams;
  const viewer = await requireViewer(asked);
  if (viewer === null) return <DeskNotice why="signIn" />;

  const date = oneOf(asked.date);
  const week = oneOf(asked.week);
  const saved = decodeTileCookie((await cookies()).get(TILE_COOKIE)?.value);
  const jar = await cookies();
  const data = await readLive(viewer, date, week, realZone(jar.get(ZONE_COOKIE)?.value));
  if (data === null) return <DeskNotice why="read" />;

  return (
    <DeskClient
      live
      data={data}
      initial={deskSet(saved, oneOf(asked.layout))}
      date={keptDate(date, data)}
      week={keptWeek(week, data)}
      home={saved.current}
      room={roomStart(oneOf(asked[ROOM_PARAM]), jar.get(ROOM_COOKIE)?.value)}
    />
  );
}

/**
 * The account's desk, or null when it could not be read at all. A part that
 * fails on its own is already a note on the desk; this is for the rest. The log
 * line names the kind of error only: its message may quote a row.
 */
async function readLive(
  viewer: Viewer,
  date: string | null,
  week: string | null,
  device: string | null,
): Promise<DeskScreenData | null> {
  try {
    return await loadLiveDesk(viewer, new Date().toISOString(), date, week, undefined, device);
  } catch (error) {
    unstable_rethrow(error);
    console.error("[v2/desk] live read failed:", error instanceof Error ? error.name : "unknown");
    return null;
  }
}

/**
 * The folder's desk, or the one error it reports. A folder whose day cannot be
 * read has no desk to show, so that comes back as a value for the error screen;
 * a quest or money file that cannot be read is already a note on the desk (see
 * loadLocalDesk). Anything else still throws.
 *
 * Separate from the component because JSX must not be built inside a try: React
 * renders an element after the function returns, so a catch around it would not
 * catch what it looks like it catches (react-hooks/error-boundaries).
 */
async function readFolder(
  dir: string,
  date: string | null,
  week: string | null,
): Promise<{ data: DeskScreenData; error?: undefined } | { data?: undefined; error: string }> {
  try {
    return { data: await loadLocalDesk(dir, new Date().toISOString(), date, week) };
  } catch (error) {
    if (error instanceof LocalSnapshotError) return { error: error.message };
    throw error;
  }
}
