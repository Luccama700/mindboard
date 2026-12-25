// The desk's door in the proxy: a signed out visitor is sent to sign in before
// anything of the desk is rendered, with a real redirect.
//
// THIS IS NOT THE LOCK. The page checks the session again for itself
// (./viewer.ts), and row level security checks it a third time, so a request
// that somehow never met the proxy still gets nothing. What this adds is the
// status: a page has already begun its answer by the time it knows who is
// asking, and can then only redirect from inside the stream.
//
// IN PRODUCTION ONLY, because that is where the sample and the snapshot folder
// are always refused, so "no session" can only mean sign in. On a preview the
// same address may be showing the invented sample to a visitor with no account,
// and which one it is is the gate's decision (./source.ts), not a second copy of
// it here. The page's own check covers a preview without fixtures.
//
// Only reading is redirected: a POST sent on to the sign in page would be a POST
// to the sign in page.

import { NextResponse, type NextRequest } from "next/server";

import { searchOf, signInAddress } from "./desk-address";
import { LIVE_DESK_OPEN, isLiveDeskPath } from "./live-switch";
import type { SessionAnswer } from "./session-answer";

/** Never kept by anybody but the browser that asked, and not by it either. */
export const PRIVATE_CACHE = "private, no-cache, no-store, max-age=0, must-revalidate";

export function deskDoor(
  request: NextRequest,
  response: NextResponse,
  answer: SessionAnswer,
  env: { VERCEL_ENV?: string } = { VERCEL_ENV: process.env.VERCEL_ENV },
): NextResponse {
  if (!LIVE_DESK_OPEN || env.VERCEL_ENV !== "production") return response;
  if (answer !== "out" || !isLiveDeskPath(request.nextUrl.pathname)) return response;
  if (request.method !== "GET" && request.method !== "HEAD") return response;

  const target = new URL(signInAddress(searchOf(request.nextUrl.searchParams)), request.nextUrl);
  const redirect = NextResponse.redirect(target, 307);
  // The session check may have cleared a dead session's cookies on the response
  // it is replaced by; the browser still has to hear about it.
  for (const cookie of response.cookies.getAll()) redirect.cookies.set(cookie);
  redirect.headers.set("Cache-Control", PRIVATE_CACHE);
  return redirect;
}
