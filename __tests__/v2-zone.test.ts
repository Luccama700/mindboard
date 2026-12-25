// The desk on the clock of the device it is read on (view/zone.ts), when that is
// not the zone the account keeps: the cookie, one ask for the desk again, and
// the one sentence that says the old app is on another clock.

import { act, cleanup, render, waitFor } from "@testing-library/react";
import { createElement, type ComponentType, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const router = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

import { sampleDesk } from "@/app/lib/v2/fixtures/sample-desk";
import { zonedIso } from "@/app/lib/snapshots/zoned-time";
import { liveRules } from "@/app/lib/v2/live/rules";
import type { LiveSettings } from "@/app/lib/v2/live/rows";
import type { DeskScreenData } from "@/app/lib/v2/view/desk-data";
import { ZONE_COOKIE, realZone, sameClock, steadyZone, zoneCookie, zoneInCookies, zoneLine, zoneName } from "@/app/lib/v2/view/zone";
import { DeskDataProvider } from "@/app/v2/_desk/desk-data-provider";
import { ZoneKeeper, ZoneNote } from "@/app/v2/_desk/zone-note";

const HOME = "America/Vancouver";
const AWAY = "America/Sao_Paulo";
const AT = "2026-12-25T15:00:00Z";

/** The browser's cookies, as far as the desk can see them. */
let jar = "";
let takes = true;
/** The small file that is asked for before a refresh: is there a connection? */
let answer: () => Promise<Response> = async () => new Response(null);
function device(zone: string) {
  const real = Intl.DateTimeFormat.prototype.resolvedOptions;
  vi.spyOn(Intl.DateTimeFormat.prototype, "resolvedOptions").mockImplementation(function (this: Intl.DateTimeFormat) {
    return { ...real.call(this), timeZone: zone };
  });
}

/** A provider for this desk that takes its children the way createElement hands them. */
const under = (data: DeskScreenData) =>
  function Under({ children }: { children?: ReactNode }) {
    return createElement(DeskDataProvider as ComponentType<{ data: DeskScreenData }>, { data }, children);
  };

beforeEach(() => {
  jar = "";
  takes = true;
  vi.spyOn(document, "cookie", "get").mockImplementation(() => jar);
  vi.spyOn(document, "cookie", "set").mockImplementation((value) => {
    if (takes) jar = value.split(";")[0];
  });
  router.refresh.mockClear();
  answer = async () => new Response(null);
  vi.stubGlobal("fetch", vi.fn(() => answer()));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("a zone name", () => {
  test("is trusted only when it is one", () => {
    expect(realZone(AWAY)).toBe(AWAY);
    for (const bad of [null, undefined, "", "America/SaoPaulo", "x; Path=/", "../../etc", "a".repeat(90)]) {
      expect(realZone(bad), String(bad)).toBeNull();
    }
  });

  test("goes to the cookie and back", () => {
    expect(zoneCookie(AWAY, true)).toBe("mb-v2-zone=America/Sao_Paulo; Path=/v2; Max-Age=31536000; SameSite=Lax; Secure");
    expect(zoneInCookies(`a=1; ${ZONE_COOKIE}=${AWAY}; b=2`)).toBe(AWAY);
    expect(zoneInCookies(`${ZONE_COOKIE}=America%2FSao_Paulo`)).toBe(AWAY);
    expect(zoneInCookies(`x${ZONE_COOKIE}=${AWAY}`)).toBeNull();
    expect(zoneInCookies("")).toBeNull();
  });

  test("two names on one clock are not a difference", () => {
    expect(sameClock(AWAY, "America/Fortaleza", AT)).toBe(true);
    expect(sameClock(AWAY, HOME, AT)).toBe(false);
    expect(zoneName(AWAY)).toBe("Sao Paulo");
    expect(zoneName("UTC")).toBe("UTC");
  });
});

describe("Vancouver, which stopped changing its clocks in 2026", () => {
  test("is UTC-7 in winter whatever zone data this runtime has", () => {
    // 09:00 on the wall there. Older data answers 08:00.
    expect(zonedIso(Date.parse("2027-01-15T16:00:00Z"), steadyZone(HOME))).toBe("2027-01-15T09:00:00-07:00");
    expect(zonedIso(Date.parse("2026-07-15T16:00:00Z"), steadyZone(HOME))).toBe("2026-07-15T09:00:00-07:00");
    expect(liveRules({ timezone: HOME } as LiveSettings, null, []).planner.timeZone).toBe(steadyZone(HOME));
    expect(steadyZone(AWAY)).toBe(AWAY);
  });

  test("is still called Vancouver, and is no other clock than the device's own", () => {
    const here = steadyZone(HOME);
    expect(zoneName(here)).toBe("Vancouver");
    expect(zoneLine({ here, device: HOME, account: HOME }, AT)).toBeNull();
    expect(zoneLine({ here, device: AWAY, account: HOME }, AT)).toBe("Times here are Vancouver time. This device is on Sao Paulo time.");
    device(HOME);
    render(createElement(ZoneKeeper, { zone: here, at: AT }));
    expect(jar).toBe(`${ZONE_COOKIE}=${HOME}`);
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe("what is said about the clocks", () => {
  test("nothing when they agree, one sentence when they do not", () => {
    expect(zoneLine({ here: AWAY, device: AWAY, account: AWAY }, AT)).toBeNull();
    expect(zoneLine({ here: AWAY, device: "America/Bahia", account: null }, AT)).toBeNull();
    expect(zoneLine({ here: AWAY, device: AWAY, account: HOME }, AT)).toBe(
      "Times here are Sao Paulo time, as on this device. The old app is still on Vancouver time.",
    );
    expect(zoneLine({ here: HOME, device: AWAY, account: HOME }, AT)).toBe(
      "Times here are Vancouver time. This device is on Sao Paulo time.",
    );
  });

  test("on the desk, with the way to Settings; never on the sample", () => {
    device(AWAY);
    const sample = sampleDesk(null);
    const at = (live: boolean): DeskScreenData => ({
      ...sample,
      accountZone: HOME,
      today: {
        ...sample.today,
        liveClock: live,
        input: { ...sample.today.input, now: AT, rules: { ...sample.today.input.rules, timeZone: AWAY } },
      },
    });
    const draw = (data: DeskScreenData) => render(createElement(under(data), null, createElement(ZoneNote))).container;
    const note = draw(at(true));
    expect(note.textContent).toContain("still on Vancouver time. Change it in Settings");
    expect(note.querySelector("a")?.getAttribute("href")).toBe("/settings");
    cleanup();
    expect(draw(at(false)).innerHTML).toBe("");
  });
});

describe("keeping the desk on the device's clock", () => {
  /** Long enough for an answer to come and be acted on. */
  const settled = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 10))));
  const keep = (zone: string) => render(createElement(ZoneKeeper, { zone, at: AT }));

  test("a first visit away from home writes the zone and asks for the desk once", async () => {
    device(AWAY);
    const { rerender } = keep(HOME);
    expect(jar).toBe(`${ZONE_COOKIE}=${AWAY}`);
    await waitFor(() => expect(router.refresh).toHaveBeenCalledTimes(1));
    // A server that does not follow it is not asked again and again.
    rerender(createElement(ZoneKeeper, { zone: HOME, at: "2026-12-25T15:05:00Z" }));
    cleanup();
    keep(HOME);
    await settled();
    expect(router.refresh).toHaveBeenCalledTimes(1);
  });

  test("a phone that landed with no connection keeps the desk it has: a refresh that fails would lose it", async () => {
    answer = () => Promise.reject(new TypeError("Failed to fetch"));
    device(AWAY);
    keep(HOME);
    await settled();
    // The zone is kept for the next reading, which LiveRefresh makes once there is a connection.
    expect(jar).toBe(`${ZONE_COOKIE}=${AWAY}`);
    expect(router.refresh).not.toHaveBeenCalled();
  });

  test("at home it writes the zone and asks for nothing", async () => {
    device(HOME);
    keep(HOME);
    await settled();
    expect(jar).toBe(`${ZONE_COOKIE}=${HOME}`);
    expect(router.refresh).not.toHaveBeenCalled();
  });

  test("a browser that keeps no cookies is never sent round in a circle", async () => {
    takes = false;
    device(AWAY);
    keep(HOME);
    await settled();
    expect(router.refresh).not.toHaveBeenCalled();
  });

  test("a phone that landed while the desk was put away is asked about when it comes back", async () => {
    device(HOME);
    jar = `${ZONE_COOKIE}=${HOME}`;
    keep(HOME);
    expect(router.refresh).not.toHaveBeenCalled();
    vi.mocked(Intl.DateTimeFormat.prototype.resolvedOptions).mockRestore();
    device(AWAY);
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
    expect(jar).toBe(`${ZONE_COOKIE}=${AWAY}`);
    await waitFor(() => expect(router.refresh).toHaveBeenCalledTimes(1));
  });
});
