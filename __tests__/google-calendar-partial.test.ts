// @vitest-environment node
// Google answers 403 both for "not yours to read" and for "too many requests".
// The second one is a calendar missing for now, and whoever asked is told; the
// events that did come are the same either way. A fake Google, invented names.

import { afterEach, beforeEach, expect, test, vi } from "vitest";

const row = { access_token: "a", refresh_token: "r", expires_at: "2099-01-01T00:00:00Z", scopes: "" };
vi.mock("@/utils/supabase/server", () => ({
  createClient: async () => ({
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: row }) }) }) }),
  }),
}));
vi.mock("@/utils/google/tokens", () => ({
  GOOGLE_TOKENS_TABLE: "google_tokens",
  encryptGoogleToken: () => "x",
  readGoogleToken: (_user: string, _column: string, value: string) => ({ value, legacy: false }),
}));

import { listEvents } from "@/utils/google/calendar";

const refusal = (reason: string) =>
  new Response(JSON.stringify({ error: { code: 403, errors: [{ reason }] } }), { status: 403 });
const answers: { list: () => Response; second: () => Response } = {
  list: () => Response.json({}),
  second: () => Response.json({}),
};
const event = { id: "one", summary: "Choir", start: { dateTime: "2026-04-15T10:00:00Z" }, end: { dateTime: "2026-04-15T11:00:00Z" } };

beforeEach(() => {
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
  answers.list = () => Response.json({ items: [{ id: "first", accessRole: "owner" }, { id: "second", accessRole: "reader" }] });
  vi.stubGlobal("fetch", async (url: URL | string) => {
    const path = new URL(url).pathname;
    if (path.endsWith("/calendarList")) return answers.list();
    if (path.includes("/second/")) return answers.second();
    return Response.json({ items: [event] });
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const read = async () => {
  const skipped = vi.fn();
  const events = await listEvents("u", { timeMin: "2026-04-13T00:00:00Z", timeMax: "2026-04-20T00:00:00Z" }, skipped);
  return { titles: events.map((e) => e.summary), skipped: skipped.mock.calls.length };
};

test("a calendar over its limit is said to be missing", async () => {
  for (const reason of ["rateLimitExceeded", "userRateLimitExceeded", "quotaExceeded"]) {
    answers.second = () => refusal(reason);
    expect(await read(), reason).toEqual({ titles: ["Choir"], skipped: 1 });
  }
  answers.second = () => new Response("not json", { status: 403 });
  expect(await read()).toEqual({ titles: ["Choir"], skipped: 1 });
});

test("a calendar that was never the account's to read is not", async () => {
  answers.second = () => refusal("forbidden");
  expect(await read()).toEqual({ titles: ["Choir"], skipped: 0 });
});

test("with the list itself over its limit, the main calendar comes and the rest is said to be missing", async () => {
  answers.list = () => refusal("rateLimitExceeded");
  expect(await read()).toEqual({ titles: ["Choir"], skipped: 1 });
  answers.list = () => refusal("insufficientPermissions");
  expect(await read()).toEqual({ titles: ["Choir"], skipped: 0 });
});
