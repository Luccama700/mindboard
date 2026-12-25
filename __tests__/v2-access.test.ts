// @vitest-environment node
// Who gets into the signed in desk, tried from the outside.
//
// Everything here goes through the real proxy and the real pages. What is faked
// is the auth service (a table of invented sessions, read from the cookie the
// request really carries) and the loader, which only writes down who it was
// called for: a loader that was never called cannot have shown anything.

import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const ANNA = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const BO = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

const state = vi.hoisted(() => ({
  open: true,
  /** The session cookie the page's request carries. */
  session: null as string | null,
  /** Every header the page's request carries. */
  headers: {} as Record<string, string>,
  loads: [] as Array<{ userId: string; date: string | null; week: string | null }>,
  load: null as null | (() => unknown),
}));

vi.mock("@/app/lib/v2/live-switch", async (original) => {
  const real = await original<typeof import("@/app/lib/v2/live-switch")>();
  return {
    isLiveDeskPath: real.isLiveDeskPath,
    get LIVE_DESK_OPEN() {
      return state.open;
    },
  };
});

vi.mock("next/headers", () => ({
  headers: () => Promise.resolve(new Headers(state.headers)),
  cookies: () =>
    Promise.resolve({
      get: () => undefined,
      getAll: () => (state.session === null ? [] : [{ name: "sb-session", value: state.session }]),
      set: () => {},
    }),
}));

interface CookieJar {
  getAll(): Array<{ name: string; value: string }>;
  setAll(cookies: Array<{ name: string; value: string; options: object }>, headers: object): void;
}

vi.mock("@supabase/ssr", () => ({
  createServerClient: (_url: string, _key: string, options: { cookies: CookieJar }) => ({
    auth: {
      getUser: async () => {
        const session = options.cookies.getAll().find((one) => one.name === "sb-session")?.value;
        const refused = (name: string, status?: number) => ({
          data: { user: null },
          error: { name, status, message: "private detail" },
        });
        if (session === "anna") return { data: { user: { id: ANNA } }, error: null };
        if (session === "bo") return { data: { user: { id: BO } }, error: null };
        if (session === "down") return refused("AuthRetryableFetchError", 0);
        if (session === "broken") return refused("AuthApiError", 500);
        if (session === undefined) return refused("AuthSessionMissingError", 400);
        // An ended or a forged session: the library clears its cookie.
        options.cookies.setAll([{ name: "sb-session", value: "", options: { path: "/", maxAge: 0 } }], {});
        return refused("AuthApiError", session === "deleted" ? 403 : 400);
      },
    },
  }),
}));

vi.mock("@/app/lib/v2/live/desk", () => ({
  loadLiveDesk: async (viewer: { userId: string }, _now: string, date: string | null, week: string | null) => {
    state.loads.push({ userId: viewer.userId, date, week });
    return state.load === null ? null : state.load();
  },
}));

import nextConfig from "@/next.config";
import { proxy } from "@/proxy";
import { NewDeskLink } from "@/app/_components/new-desk-link";
import { safeNextPath } from "@/app/auth/callback/next-path";
import { sampleDesk } from "@/app/lib/v2/fixtures/sample-desk";
import { sessionAnswer } from "@/app/lib/v2/session-answer";
import { DeskClient } from "@/app/v2/_desk/desk-client";
import { OldAppLink } from "@/app/v2/_desk/old-app-link";
import DeskPage, { dynamic } from "@/app/v2/desk/page";
import V2RootPage from "@/app/v2/page";
import PanesPage from "@/app/v2/panes/page";
import TodayPage from "@/app/v2/today/page";
import WeekPage from "@/app/v2/week/page";

const ORIGIN = "https://mindboard.example.app";
const NOT_FOUND = "NEXT_HTTP_ERROR_FALLBACK;404";
const OUT_SESSIONS = [null, "expired", "forged", "deleted"];

beforeEach(() => {
  Object.assign(state, { open: true, session: null, headers: {}, loads: [], load: null });
  vi.stubEnv("VERCEL_ENV", "production");
  vi.stubEnv("V2_FIXTURES", "");
  vi.stubEnv("V2_LOCAL_SNAPSHOT", "");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

function ask(
  path: string,
  { session = null, method = "GET", headers = {} }: { session?: string | null; method?: string; headers?: Record<string, string> } = {},
) {
  const cookie: Record<string, string> = session === null ? {} : { cookie: `sb-session=${session}` };
  return proxy(new NextRequest(`${ORIGIN}${path}`, { method, headers: { ...headers, ...cookie } }));
}

type Search = Record<string, string | string[] | undefined>;
type Page = (props?: { searchParams?: Promise<Search> }) => unknown;

/** What a page answers with: the element its child returned, or what it threw. */
async function open(page: Page, search: Search = {}): Promise<{ element?: ReactElement; digest?: string }> {
  try {
    const outer = page({ searchParams: Promise.resolve(search) }) as {
      type: (props: unknown) => Promise<ReactElement>;
      props: unknown;
    };
    return { element: await outer.type(outer.props) };
  } catch (error) {
    return { digest: String((error as { digest?: unknown }).digest) };
  }
}

describe("the proxy, with nobody signed in", () => {
  test("sends every kind of ended session to sign in, and says to come back", async () => {
    for (const session of OUT_SESSIONS) {
      for (const path of ["/v2/desk", "/v2"]) {
        const answer = await ask(path, { session });
        expect(answer.status, `${session} ${path}`).toBe(307);
        expect(answer.headers.get("location")).toBe(`${ORIGIN}/login?next=%2Fv2%2Fdesk`);
        expect(answer.headers.get("cache-control")).toMatch(/private.*no-store/);
      }
    }
  });

  test("keeps the desk's own search on the way, and nothing else of the address", async () => {
    const answer = await ask("/v2/desk?layout=week&week=2026-04-20&next=https://evil.example&date=//evil.example&_rsc=abc");
    const target = new URL(answer.headers.get("location") as string);
    expect(target.origin + target.pathname).toBe(`${ORIGIN}/login`);
    const next = target.searchParams.get("next") as string;
    expect(next).toBe("/v2/desk?week=2026-04-20&layout=week");
    // The callback takes exactly that back.
    expect(safeNextPath(next, ORIGIN)).toBe(next);
  });

  test("is not talked round by a header, a prefetch or an RSC request", async () => {
    const crafted: Array<Record<string, string>> = [
      { rsc: "1" },
      { rsc: "1", "next-router-prefetch": "1", "next-router-state-tree": "%5B%22%22%5D" },
      { rsc: "1", "next-router-segment-prefetch": "/_tree" },
      { purpose: "prefetch", "sec-purpose": "prefetch;prerender" },
      { "x-middleware-subrequest": "proxy:proxy:proxy:proxy:proxy" },
      { host: "localhost:3000", "x-forwarded-host": "127.0.0.1" },
      { "x-user-id": ANNA, authorization: `Bearer ${ANNA}` },
      { "x-vercel-env": "preview", "x-forwarded-for": "127.0.0.1" },
    ];
    for (const headers of crafted) {
      const answer = await ask("/v2/desk", { headers });
      expect(answer.status, JSON.stringify(headers)).toBe(307);
      expect(answer.headers.get("location")).toBe(`${ORIGIN}/login?next=%2Fv2%2Fdesk`);
    }
    expect((await ask("/v2/desk", { method: "HEAD" })).status).toBe(307);
  });

  test("still clears the dead session's cookie on the redirect", async () => {
    const answer = await ask("/v2/desk", { session: "expired" });
    expect(answer.cookies.get("sb-session")?.value).toBe("");
  });

  test("leaves every other address, and a POST, exactly as they were", async () => {
    for (const path of ["/", "/login?next=/v2/desk", "/tasks", "/api/v2/status", "/v2/today", "/v2/desk-notes"]) {
      const answer = await ask(path);
      expect(answer.headers.get("location"), path).toBeNull();
      expect(answer.headers.get("x-middleware-next"), path).toBe("1");
    }
    expect((await ask("/v2/desk", { method: "POST" })).headers.get("location")).toBeNull();
  });
});

describe("the proxy lets through", () => {
  test("a signed in account, and one the sign in service could not speak for", async () => {
    for (const session of ["anna", "down", "broken"]) {
      expect((await ask("/v2/desk", { session })).headers.get("location"), session).toBeNull();
    }
  });

  test("a preview, where the page decides (it may be showing the sample)", async () => {
    vi.stubEnv("VERCEL_ENV", "preview");
    expect((await ask("/v2/desk")).headers.get("location")).toBeNull();
  });
});

// The proxy may never have run, so the page is tried on its own.
describe("the page, with no proxy in front of it", () => {
  test("reads nothing and goes to sign in without a session", async () => {
    for (const env of ["production", "preview", "development"]) {
      vi.stubEnv("VERCEL_ENV", env);
      for (const session of OUT_SESSIONS) {
        state.session = session;
        const { digest } = await open(DeskPage as Page, { layout: "week" });
        expect(digest, `${env} ${session}`).toContain("NEXT_REDIRECT");
        expect(digest).toContain("/login?next=%2Fv2%2Fdesk%3Flayout%3Dweek");
      }
    }
    expect(state.loads).toEqual([]);
  });

  test("takes who is asking from the session, whatever else the request claims", async () => {
    state.session = "bo";
    state.load = () => sampleDesk(null);
    state.headers = { "x-user-id": ANNA, authorization: `Bearer ${ANNA}`, host: "localhost" };
    const { element } = await open(DeskPage as Page, { user: ANNA, userId: ANNA, user_id: ANNA, viewer: ANNA });
    expect(element?.type).toBe(DeskClient);
    expect(state.loads).toEqual([{ userId: BO, date: null, week: null }]);
  });

  test("asks again for the next request: nothing of one account is kept for another", async () => {
    state.load = () => sampleDesk(null);
    for (const session of ["anna", "bo", "anna"]) {
      state.session = session;
      await open(DeskPage as Page);
    }
    expect(state.loads.map((load) => load.userId)).toEqual([ANNA, BO, ANNA]);
    state.session = null;
    expect((await open(DeskPage as Page)).digest).toContain("NEXT_REDIRECT");
    expect(state.loads).toHaveLength(3);
    expect(dynamic).toBe("force-dynamic");
  });

  test("says so, with no data, when the sign in service does not answer", async () => {
    for (const session of ["down", "broken"]) {
      state.session = session;
      const { element } = await open(DeskPage as Page);
      const html = renderToStaticMarkup(element as ReactElement);
      expect(html).toContain("The sign-in service didn&#x27;t answer");
      expect(html).toContain('href="/"');
      expect(html).not.toContain("private detail");
    }
    expect(state.loads).toEqual([]);
  });

  test("says so when the read fails, and keeps the error's words out of the page and the log", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    state.session = "anna";
    for (const load of [
      null,
      () => {
        throw new Error("row 'Dentist' is not a task");
      },
    ]) {
      state.load = load;
      const { element } = await open(DeskPage as Page);
      const html = renderToStaticMarkup(element as ReactElement);
      expect(html).toContain("your data didn&#x27;t load");
      expect(html).not.toContain("Dentist");
    }
    expect(log).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(log.mock.calls)).not.toContain("Dentist");
  });
});

describe("what stays shut in production", () => {
  test("the sample and the folder, whatever is set and whoever asks", async () => {
    vi.stubEnv("V2_FIXTURES", "1");
    vi.stubEnv("V2_LOCAL_SNAPSHOT", process.cwd());
    for (const session of [null, "anna"]) {
      state.session = session;
      for (const page of [TodayPage, WeekPage, PanesPage]) {
        expect((await open(page as Page)).digest).toBe(NOT_FOUND);
      }
    }
    // The desk goes to the session's own data, never to the invented day.
    await open(DeskPage as Page);
    expect(state.loads.map((load) => load.userId)).toEqual([ANNA]);
  });

  test("/v2 only points at the desk, which does the asking", async () => {
    const { digest } = await open(V2RootPage as Page, { layout: "money", next: "//evil.example" });
    expect(digest).toContain("NEXT_REDIRECT");
    expect(digest).toContain(";/v2/desk?layout=money;");
    expect(state.loads).toEqual([]);
  });

  test("everything, for everyone, once the one constant is off", async () => {
    state.open = false;
    for (const session of [null, "anna"]) {
      state.session = session;
      for (const page of [DeskPage, V2RootPage]) {
        expect((await open(page as Page)).digest).toBe(NOT_FOUND);
      }
      expect((await ask("/v2/desk", { session })).headers.get("location")).toBeNull();
    }
    expect(NewDeskLink()).toBeNull();
    expect(state.loads).toEqual([]);
  });
});

describe("around the desk", () => {
  test("no cache may keep a v2 page, whatever its answer was", async () => {
    const rules = await nextConfig.headers?.();
    const v2 = rules?.find((rule) => rule.source === "/v2/:path*");
    expect(v2?.headers).toContainEqual({ key: "Cache-Control", value: "private, no-store" });
  });

  test("the two apps point at each other with plain anchors", () => {
    expect(renderToStaticMarkup(NewDeskLink() as ReactElement)).toContain('href="/v2/desk"');
    expect(renderToStaticMarkup(OldAppLink())).toContain('href="/"');
  });

  test("a session answer is only ever in, out or unknown", () => {
    const user = { id: ANNA };
    expect(sessionAnswer({ data: { user } })).toBe("in");
    expect(sessionAnswer({ data: { user: null }, error: null })).toBe("out");
    // An error never lets anybody in, even beside a user.
    expect(sessionAnswer({ data: { user }, error: { name: "AuthApiError", status: 403 } })).toBe("out");
    expect(sessionAnswer({ data: { user }, error: { name: "AuthRetryableFetchError" } })).toBe("unknown");
    expect(sessionAnswer({ data: { user: null }, error: { status: 429 } })).toBe("unknown");
  });
});
