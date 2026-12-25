// The page's own part of room view and of the device's clock: what it reads off
// the request (two cookies and `?room`) and what it hands on.

import type { ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const request = vi.hoisted(() => ({ cookies: {} as Record<string, string> }));
vi.mock("next/headers", () => ({
  headers: () => Promise.resolve({ get: (name: string) => (name.toLowerCase() === "host" ? "127.0.0.1:3111" : null) }),
  cookies: () =>
    Promise.resolve({
      get: (name: string) => (name in request.cookies ? { name, value: request.cookies[name] } : undefined),
    }),
}));
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  useRouter: () => ({ refresh: () => {} }),
}));
const viewer = vi.hoisted(() => ({ now: { userId: "someone", client: {} } as unknown }));
vi.mock("@/app/lib/v2/viewer", () => ({ requireViewer: () => Promise.resolve(viewer.now) }));
const live = vi.hoisted(() => ({ asked: [] as unknown[][] }));
vi.mock("@/app/lib/v2/live/desk", async () => {
  const { sampleDesk } = await import("@/app/lib/v2/fixtures/sample-desk");
  return {
    loadLiveDesk: (...args: unknown[]) => {
      live.asked.push(args);
      return Promise.resolve(sampleDesk(null));
    },
  };
});
vi.mock("@/app/lib/v2/live-switch", () => ({ LIVE_DESK_OPEN: true }));

import { ROOM_COOKIE, type RoomStart } from "@/app/lib/v2/view/room";
import { ZONE_COOKIE } from "@/app/lib/v2/view/zone";
import DeskPage from "@/app/v2/desk/page";

async function roomOf(search: Record<string, string | string[]> = {}): Promise<RoomStart | undefined> {
  const outer = DeskPage({ searchParams: Promise.resolve(search) }) as unknown as {
    type: (props: unknown) => Promise<ReactElement<{ room?: RoomStart }>>;
    props: unknown;
  };
  return (await outer.type(outer.props)).props.room;
}

beforeEach(() => {
  request.cookies = {};
  live.asked.length = 0;
  vi.stubEnv("V2_LOCAL_SNAPSHOT", "");
});
afterEach(() => vi.unstubAllEnvs());

describe.each([
  ["the sample", "1", "preview"],
  ["a signed in account", "", "production"],
])("room view on %s", (_name, fixtures, where) => {
  test("starts as the cookie or the address says", async () => {
    vi.stubEnv("V2_FIXTURES", fixtures);
    vi.stubEnv("VERCEL_ENV", where);
    expect(await roomOf()).toEqual({ asked: null, saved: false });
    expect(await roomOf({ room: "1" })).toEqual({ asked: true, saved: false });
    expect(await roomOf({ room: ["1", "0"] })).toEqual({ asked: null, saved: false });
    request.cookies[ROOM_COOKIE] = "1";
    expect(await roomOf()).toEqual({ asked: null, saved: true });
    expect(await roomOf({ room: "0" })).toEqual({ asked: false, saved: true });
    expect(live.asked).toHaveLength(fixtures === "1" ? 0 : 5);
  });
});

test("a signed in desk is read on the device's zone, and only on a real one", async () => {
  vi.stubEnv("V2_FIXTURES", "");
  vi.stubEnv("VERCEL_ENV", "production");
  const zoneAsked = async (cookie?: string) => {
    request.cookies = cookie === undefined ? {} : { [ZONE_COOKIE]: cookie };
    await roomOf();
    return live.asked.at(-1)?.[5];
  };
  expect(await zoneAsked()).toBeNull();
  expect(await zoneAsked("America/Sao_Paulo")).toBe("America/Sao_Paulo");
  expect(await zoneAsked("America/SaoPaulo")).toBeNull();
  expect(await zoneAsked("<script>")).toBeNull();
});
