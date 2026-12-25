// The one switch for the signed in desk.
//
// `true` lets a signed in account open /v2/desk on its own data, production
// included. `false` closes it again everywhere: /v2 and /v2/desk answer not
// found, the proxy stops sending visitors to sign in for them, and the old app
// stops showing its link. That one word is the whole revert.
//
// It is a constant and not an environment variable on purpose: opening the desk
// must need no change on the host, and closing it must be a commit anyone can
// read. What it does NOT decide is who sees what: that is the session's
// business, checked on every request by ./viewer.ts.
//
// A LEAF: no imports, so the proxy and a client component can both read it.

export const LIVE_DESK_OPEN: boolean = true;

/** The two addresses the switch opens. Every other v2 page keeps its own gate. */
export function isLiveDeskPath(pathname: string): boolean {
  const bare = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  return bare === "/v2" || bare === "/v2/desk";
}
