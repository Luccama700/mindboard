// Which clock the desk is read on when its owner is away from home.
//
// THE DEVICE SAYS WHERE THE PERSON IS. The account keeps one time zone, chosen
// by hand in the old app's Settings. A phone changes its own the moment it
// lands. Read on the account's zone in another country, "today" turns over
// hours late, the now line points at the wrong hour and an evening event is
// drawn on the next day. So the browser tells the server its zone in a cookie,
// and the desk is planned and drawn on it; a TV left at home keeps home time.
//
// THE ACCOUNT'S ZONE IS NEVER CHANGED FROM HERE. The old app and the agents
// still use it, so when the two clocks differ the desk says so in one sentence,
// with the way to change it (zone-note.tsx).
//
// ONLY A REAL CLOCK MOVES. The sample and a saved copy keep the zone they were
// made in.

import { safeTimeZone } from "@/app/_components/date-utils";
import { zonedIso } from "@/app/lib/snapshots/zoned-time";
import type { Instant } from "@/app/lib/v2/types";

/** The cookie that carries this device's zone to the server. Sent under /v2 only. */
export const ZONE_COOKIE = "mb-v2-zone";

const ZONE_COOKIE_AGE = 31_536_000;
/** An IANA name, and nothing that would need escaping in a cookie. */
const ZONE_NAME = /^[A-Za-z][A-Za-z0-9_+\-/]{0,63}$/;

/** A zone name worth trusting: the right shape, and one this runtime knows. Null otherwise. */
export function realZone(value: string | null | undefined): string | null {
  if (typeof value !== "string" || !ZONE_NAME.test(value)) return null;
  return safeTimeZone(value);
}

/** The cookie as `document.cookie` is given it. */
export function zoneCookie(zone: string, secure: boolean): string {
  const attributes = ["Path=/v2", `Max-Age=${ZONE_COOKIE_AGE}`, "SameSite=Lax"];
  if (secure) attributes.push("Secure");
  return [`${ZONE_COOKIE}=${zone}`, ...attributes].join("; ");
}

/** The zone in a `document.cookie` string, when it is a real one. */
export function zoneInCookies(cookies: string): string | null {
  for (const part of cookies.split(";")) {
    const pair = part.trim();
    if (!pair.startsWith(`${ZONE_COOKIE}=`)) continue;
    const value = pair.slice(ZONE_COOKIE.length + 1);
    // A cookie written by another library may arrive escaped; ours never is.
    return realZone(value.replace(/%2F/gi, "/"));
  }
  return null;
}

/**
 * British Columbia stopped changing its clocks in 2026 and stays on UTC-7. A
 * runtime with older zone data still falls back to UTC-8 on 2026-11-01, and then
 * every hour of the winter is drawn one off. Nothing says which data a server or
 * a phone has, so the desk reads that zone under a name every runtime knows as
 * UTC-7, all year. (The desk never opens on a day before the change.)
 */
const STEADY = "Etc/GMT+7";
const STEADY_NAMES: ReadonlySet<string> = new Set(["America/Vancouver", "Canada/Pacific"]);

/** The zone to count in: the same clock as `zone`, whatever this runtime's zone data. */
export function steadyZone(zone: string): string {
  return STEADY_NAMES.has(zone) ? STEADY : zone;
}

/** The clock a desk is read on, and the one its account's stored times were written on. */
export interface Clocks {
  here: string;
  account: string;
}

/** Whether two zones show the same time at an instant: a name alone is not a difference. */
export function sameClock(a: string, b: string, at: Instant): boolean {
  if (steadyZone(a) === steadyZone(b)) return true;
  const ms = Date.parse(at);
  return Number.isFinite(ms) && zonedIso(ms, steadyZone(a)) === zonedIso(ms, steadyZone(b));
}

/** "Sao Paulo", from "America/Sao_Paulo". */
export function zoneName(zone: string): string {
  if (zone === STEADY) return "Vancouver";
  return zone.slice(zone.lastIndexOf("/") + 1).replaceAll("_", " ");
}

export const ZONE_COPY = {
  /** The desk is on the device's clock and the account is on another. */
  following: "Times here are {here} time, as on this device. The old app is still on {account} time.",
  /** The desk could not follow the device (its first moment, or cookies are off). */
  apart: "Times here are {here} time. This device is on {device} time.",
  /** The way to change the account's zone. */
  change: "Change it in Settings",
} as const;

/** The old app's page where the account's zone is chosen. */
export const ZONE_SETTINGS = "/settings";

/** What to say about the clocks, or null when they all agree. */
export function zoneLine(zones: { here: string; device: string | null; account: string | null }, at: Instant): string | null {
  const { here, device, account } = zones;
  if (device !== null && !sameClock(here, device, at)) {
    return ZONE_COPY.apart.replace("{here}", zoneName(here)).replace("{device}", zoneName(device));
  }
  if (account !== null && !sameClock(here, account, at)) {
    return ZONE_COPY.following.replace("{here}", zoneName(here)).replace("{account}", zoneName(account));
  }
  return null;
}
