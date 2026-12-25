// What the sign in service's answer means for the desk's door.
//
// Three answers, not two. "Out" is a visitor with no session, or one that has
// ended: they are sent to sign in. "Unknown" is the service not answering: a
// signed in owner on a bad connection must not be thrown out to a sign in page
// that cannot work either, so they are told what happened instead. NEITHER ONE
// EVER SEES DATA: only "in" does.
//
// A leaf: the proxy and the page read the same rule.

export type SessionAnswer = "in" | "out" | "unknown";

/** The two names the auth client gives a request that got no usable answer. */
const NO_ANSWER = ["AuthRetryableFetchError", "AuthUnknownError"];

export function sessionAnswer(result: {
  data: { user: { id: string } | null };
  error?: { name?: string; status?: number } | null;
}): SessionAnswer {
  const { error } = result;
  if (error === null || error === undefined) return result.data.user === null ? "out" : "in";
  if (error.name !== undefined && NO_ANSWER.includes(error.name)) return "unknown";
  if (error.status === 429 || (error.status ?? 0) >= 500) return "unknown";
  return "out";
}
