// Which page a signed out visitor gets at "/". This is the one switch.
//
//   "classic": the landing that has always been there. What it is today.
//   "mind":    "/" sends the visitor to the new landing at MIND_LANDING_PATH,
//              and that page stops asking search engines to stay away.
//
// Until the owner says yes to changing the public front page this stays "classic":
// the new landing is then only reachable by its own address, is linked from
// nowhere outside /try, and is marked noindex.

export type FrontPage = "classic" | "mind";

export const FRONT_PAGE: FrontPage = "classic";

/** The new landing's own address. */
export const MIND_LANDING_PATH = "/welcome";

/** The sample board anybody can drag, without an account. */
export const TRY_PATH = "/try";

/** Where "/" sends a signed out visitor, or null to draw the classic landing there. */
export function frontPageRedirect(front: FrontPage): string | null {
  return front === "mind" ? MIND_LANDING_PATH : null;
}

/** Search engines may list the new landing only once it is the front page. */
export function landingRobots(front: FrontPage): { index: boolean; follow: boolean } {
  return front === "mind" ? { index: true, follow: true } : { index: false, follow: false };
}
