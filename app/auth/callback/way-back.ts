// The way back to the desk, across sign in.
//
// The auth service only sends a visitor to an address its settings accept, and
// this repo cannot see those settings: `/auth/callback?next=...` may be refused
// where the plain `/auth/callback` of every ordinary sign in is not, and a
// refused address leaves the visitor signed out somewhere else. So a desk
// address travels in a short cookie, and the address that has to be accepted
// stays the plain one. Every other `next` (the connector's) goes as it did.
//
// Set when a sign in starts, sent to the callback alone, gone after ten minutes.
// It is a place and not a right: the callback checks it like any `next`, and
// takes nothing from it but the desk.
//
// Pure: the login page and the callback share it, and a test can read it.

import { isLiveDeskPath } from "@/app/lib/v2/live-switch";
import { safeNextPath } from "./next-path";

const COOKIE = "mb-way-back";

/** Any origin: only to split a path of our own into its parts. */
const HERE = "https://here.invalid";

/** `next` when it is an address on the desk, or null. */
function deskOnly(next: string | null): string | null {
  const safe = safeNextPath(next, HERE);
  return isLiveDeskPath(new URL(safe, HERE).pathname) ? safe : null;
}

/** Where the auth service should answer, and the cookie to set before leaving. */
export function signInTrip(next: string | null, page: URL): { redirectTo: string; cookie: string } {
  const callback = `${page.origin}/auth/callback`;
  const desk = deskOnly(next);
  const secure = page.protocol === "https:" ? "; Secure" : "";
  const kept = (value: string, seconds: number) =>
    `${COOKIE}=${value}; Path=/auth/callback; Max-Age=${seconds}; SameSite=Lax${secure}`;
  if (desk !== null) return { redirectTo: callback, cookie: kept(encodeURIComponent(desk), 600) };
  // An earlier trip to the desk that was given up must not steer this one.
  return {
    redirectTo: next === null ? callback : `${callback}?next=${encodeURIComponent(next)}`,
    cookie: kept("", 0),
  };
}

/** The desk address a callback request carries, or null. */
export function wayBackOf(cookieHeader: string | null): string | null {
  for (const pair of (cookieHeader ?? "").split(";")) {
    const at = pair.indexOf("=");
    if (at === -1 || pair.slice(0, at).trim() !== COOKIE) continue;
    try {
      return deskOnly(decodeURIComponent(pair.slice(at + 1).trim()));
    } catch {
      return null;
    }
  }
  return null;
}
