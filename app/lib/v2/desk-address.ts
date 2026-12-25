// The desk's own address, and the way back to it through sign in.
//
// Three search parameters go along, `date`, `week` and `layout`, and only when
// the value is one short plain token. Anything else is dropped: the address is
// somebody else's text, it ends up inside another address, and the desk reads
// each of the three for itself and judges it again.
//
// A LEAF, so the proxy, the pages and the tests build the same string.

export type Search = Record<string, string | string[] | undefined>;

export const DESK_PATH = "/v2/desk";

/** The old app, which every screen of the desk stays one press away from. */
export const OLD_APP_PATH = "/";

/** The only parameters that go on to the desk. */
const CARRIED = ["date", "week", "layout"] as const;

const PLAIN_TOKEN = /^[A-Za-z0-9-]{1,40}$/;

/**
 * The address on the desk: its three keys, each kept only when it is one plain
 * string. A repeated parameter arrives as a list, which is not any one value.
 */
export function deskAddress(asked: Search): string {
  const kept = new URLSearchParams();
  for (const key of CARRIED) {
    const value = asked[key];
    if (typeof value === "string" && PLAIN_TOKEN.test(value)) kept.set(key, value);
  }
  const query = kept.toString();
  return query === "" ? DESK_PATH : `${DESK_PATH}?${query}`;
}

/** The sign in page, told to come back to this desk. */
export function signInAddress(asked: Search): string {
  return `/login?next=${encodeURIComponent(deskAddress(asked))}`;
}

/** A URL's search as a page sees it: a repeated key becomes a list. */
export function searchOf(params: URLSearchParams): Search {
  const asked: Search = {};
  for (const key of new Set(params.keys())) {
    const all = params.getAll(key);
    asked[key] = all.length === 1 ? all[0] : all;
  }
  return asked;
}
