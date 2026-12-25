"use client";

import { useEffect, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";

import type { Instant } from "@/app/lib/v2/types";
import { ZONE_COPY, ZONE_SETTINGS, realZone, sameClock, zoneCookie, zoneInCookies, zoneLine } from "@/app/lib/v2/view/zone";
import { useDeskData } from "./desk-data-provider";
import { connected } from "./live-refresh";

/** The browser's own zone, or null when it does not name a real one. */
export function deviceZone(): string | null {
  return realZone(Intl.DateTimeFormat().resolvedOptions().timeZone);
}

/** A phone changes its zone while the desk is put away, so it is looked at again when it comes back. */
function onReturn(listener: () => void): () => void {
  document.addEventListener("visibilitychange", listener);
  return () => document.removeEventListener("visibilitychange", listener);
}

/**
 * Keeps a live desk on this device's clock (view/zone.ts): writes the cookie the
 * server reads the zone from, and asks for the desk again when the one on screen
 * was drawn on another clock.
 *
 * ONE ASK PER ZONE. It asks only when the cookie changed and can be read back,
 * so a browser that refuses cookies, or a server that does not follow them, is
 * told once in words (ZoneNote) and never reloaded in a circle.
 *
 * NOT WITHOUT A CONNECTION: a phone knows the new zone before it has data, and a
 * refresh that fails would lose the desk (live-refresh.tsx). The cookie is
 * written by then, so the next reading is on the right clock anyway.
 */
export function ZoneKeeper({ zone, at }: { zone: string; at: Instant }) {
  const router = useRouter();
  const device = useSyncExternalStore(onReturn, deviceZone, () => null);
  useEffect(() => {
    if (device === null || zoneInCookies(document.cookie) === device) return;
    document.cookie = zoneCookie(device, window.location.protocol === "https:");
    if (zoneInCookies(document.cookie) !== device || sameClock(zone, device, at)) return;
    void connected().then((ok) => {
      if (ok) router.refresh();
    });
  }, [device, zone, at, router]);
  return null;
}

/**
 * One sentence when the desk, this device and the account are not all on one
 * clock, with the way to settle it. Nothing at all when they are, on the
 * server, and on data with no real clock.
 */
export function ZoneNote() {
  const { today, accountZone = null } = useDeskData();
  const device = useSyncExternalStore(onReturn, deviceZone, () => null);
  if (today.liveClock !== true || device === null) return null;
  const line = zoneLine({ here: today.input.rules.timeZone, device, account: accountZone }, today.input.now);
  if (line === null) return null;
  return (
    <p className="v2-zone-note">
      {line} <a href={ZONE_SETTINGS}>{ZONE_COPY.change}</a>
    </p>
  );
}
