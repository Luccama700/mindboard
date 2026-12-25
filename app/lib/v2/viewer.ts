import "server-only";

// Who is looking at the live desk.
//
// EVERY LIVE READ TAKES A `Viewer`, AND THIS IS THE ONLY PLACE ONE IS MADE. The
// brand below is not exported, so a loader cannot be called with an id out of an
// address, a header or a cookie: the type does not fit. The id is the one the
// auth service returned for this request's session, asked for again here even
// though the proxy already asked, because the proxy is not a lock.
//
// The client is the visitor's own (publishable key, their session cookie), so
// row level security applies to everything read with it. Keep an explicit
// `user_id` filter on every query all the same.

import { redirect } from "next/navigation";
import type { SupabaseClient } from "@supabase/supabase-js";

import { createClient } from "@/utils/supabase/server";
import { signInAddress, type Search } from "./desk-address";
import { sessionAnswer } from "./session-answer";

declare const checked: unique symbol;

/** A signed in account, checked for this request. */
export interface Viewer {
  readonly userId: string;
  readonly client: SupabaseClient;
  readonly [checked]: true;
}

/**
 * The signed in account of this request.
 *
 * With no session, or one that has ended, it does not return: the visitor goes
 * to sign in and comes back to the desk they asked for. Null means the sign in
 * service did not answer, so nobody knows who this is: show that, and no data.
 */
export async function requireViewer(asked: Search): Promise<Viewer | null> {
  const client = await createClient();
  const result = await client.auth.getUser();
  const answer = sessionAnswer(result);
  if (answer === "unknown") return null;
  const user = result.data.user;
  if (answer === "out" || user === null) redirect(signInAddress(asked));
  return { userId: user.id, client } as Viewer;
}
