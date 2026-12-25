// Room view, the parts the server and the browser share: the one word it says
// in place of anything private, and how a page is asked to start in it.
//
// THE CHOICE IS THE DEVICE'S. It is kept in this browser's storage
// (app/v2/_components/mind/context.tsx) and copied to a cookie, because the
// server can read only the cookie: with it, the first frame a TV paints is
// already room view. The cookie says "1" and nothing else, and it is only sent
// to this app's own pages under /v2.
//
// `?room=1` ASKS FOR ONE PAGE. It wins over the device's choice and is never
// saved, so a link opened on a phone does not leave the phone in room view.

/** What room view says in place of a private thing's name, everywhere. */
export const ROOM_PRIVATE = "Private";

/** The cookie that carries this device's choice to the server. */
export const ROOM_COOKIE = "mb-v2-room";

/** The search parameter that asks for room view, or against it, on one page. */
export const ROOM_PARAM = "room";

/** A year, in seconds, as the desk's own cookie. */
const ROOM_COOKIE_AGE = 31_536_000;

/** How a page starts. */
export interface RoomStart {
  /** What the address asked for, or null when it did not say. */
  asked: boolean | null;
  /** What this device chose, as its cookie has it. */
  saved: boolean;
}

/** How this request asks the page to start. Anything but "1" and "0" is not an answer. */
export function roomStart(param: string | null, cookie: string | undefined): RoomStart {
  return { asked: param === "1" ? true : param === "0" ? false : null, saved: cookie === "1" };
}

/** The cookie as `document.cookie` is given it; out of room view it is taken away. */
export function roomCookie(room: boolean, secure: boolean): string {
  const attributes = ["Path=/v2", `Max-Age=${room ? ROOM_COOKIE_AGE : 0}`, "SameSite=Lax"];
  if (secure) attributes.push("Secure");
  return [`${ROOM_COOKIE}=${room ? "1" : ""}`, ...attributes].join("; ");
}
