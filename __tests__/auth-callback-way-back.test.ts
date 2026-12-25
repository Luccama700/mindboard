// @vitest-environment node
// The way back to the desk through sign in: what the login button asks for, what
// it leaves in the browser, and where the callback then sends that browser. A
// sign in that fails keeps the way back, so the second try still lands there;
// and nothing but a place inside this app is ever followed.

import { beforeEach, describe, expect, test, vi } from "vitest";

const auth = vi.hoisted(() => ({ ok: false }));

vi.mock("@/utils/supabase/server", () => ({
  createClient: async () => ({
    auth: {
      exchangeCodeForSession: async () =>
        auth.ok
          ? { data: { session: { user: { id: "u" }, provider_token: null } }, error: null }
          : { data: { session: null }, error: { message: "no" } },
    },
  }),
}));

import { GET } from "@/app/auth/callback/route";
import { signInTrip, wayBackOf } from "@/app/auth/callback/way-back";

const ORIGIN = "https://mindboard.example.app";
const LOGIN = new URL(`${ORIGIN}/login`);
const DESK = "/v2/desk?layout=week";

const after = async (query: string, cookie?: string) =>
  (
    await GET(new Request(`${ORIGIN}/auth/callback${query}`, { headers: cookie === undefined ? {} : { cookie } }))
  ).headers.get("location");

/** What the browser sends back of a cookie it was given. */
const sent = (cookie: string) => cookie.split(";")[0];

beforeEach(() => {
  auth.ok = false;
});

describe("a failed sign in", () => {
  test("goes back to the sign in page with the desk still as the next stop", async () => {
    for (const code of ["", "&code=bad"]) {
      expect(await after(`?next=${encodeURIComponent("/v2/desk?layout=week")}${code}`)).toBe(
        `${ORIGIN}/login?error=auth&next=%2Fv2%2Fdesk%3Flayout%3Dweek`,
      );
    }
    const cookie = sent(signInTrip(DESK, LOGIN).cookie);
    expect(await after("?error=access_denied", cookie)).toBe(
      `${ORIGIN}/login?error=auth&next=%2Fv2%2Fdesk%3Flayout%3Dweek`,
    );
  });

  test("answers as it always did with no next, or with somebody else's", async () => {
    for (const query of ["", "?next=//evil.example", "?next=@evil.example", "?next=https://evil.example"]) {
      expect(await after(query)).toBe(`${ORIGIN}/login?error=auth`);
    }
  });
});

describe("a sign in that starts at the desk", () => {
  test("asks for the plain callback, the one every sign in already uses, and lands on the desk", async () => {
    auth.ok = true;
    const trip = signInTrip(DESK, LOGIN);
    expect(trip.redirectTo).toBe(`${ORIGIN}/auth/callback`);
    expect(trip.cookie).toMatch(/; Path=\/auth\/callback; Max-Age=600; SameSite=Lax; Secure$/);
    expect(await after("?code=good", `theme=dark; ${sent(trip.cookie)}; sb-session=x`)).toBe(`${ORIGIN}${DESK}`);
  });

  test("leaves the connector's way back, and an ordinary sign in, as they were", async () => {
    auth.ok = true;
    const authorize = "/api/mcp/oauth/authorize?client_id=a&state=b";
    const connector = signInTrip(authorize, LOGIN);
    expect(connector.redirectTo).toBe(`${ORIGIN}/auth/callback?next=${encodeURIComponent(authorize)}`);
    expect(await after(`?code=good&next=${encodeURIComponent(authorize)}`)).toBe(`${ORIGIN}${authorize}`);

    const plain = signInTrip(null, LOGIN);
    expect(plain.redirectTo).toBe(`${ORIGIN}/auth/callback`);
    expect(await after("?code=good")).toBe(`${ORIGIN}/`);
    // Both forget a trip to the desk that was given up.
    for (const { cookie } of [connector, plain]) expect(cookie).toMatch(/^mb-way-back=; .*Max-Age=0/);
  });

  test("an address in the callback itself wins over the cookie", async () => {
    auth.ok = true;
    const cookie = sent(signInTrip(DESK, LOGIN).cookie);
    expect(await after("?code=good&next=%2Ftasks", cookie)).toBe(`${ORIGIN}/tasks`);
  });

  test("a planted cookie leads nowhere but the desk", async () => {
    auth.ok = true;
    for (const planted of [
      "//evil.example/v2/desk",
      "/\\evil.example/v2/desk",
      "https://evil.example/v2/desk",
      "/\t/evil.example/v2/desk",
      "/v2/desk/../../tasks",
      "/api/account/export",
      "/v2/today",
    ]) {
      const cookie = `mb-way-back=${encodeURIComponent(planted)}`;
      expect(wayBackOf(cookie), planted).toBeNull();
      expect(await after("?code=good", cookie), planted).toBe(`${ORIGIN}/`);
    }
    for (const broken of ["mb-way-back=%E0%A4%A", "mb-way-back", "mb-way-back=", "xmb-way-back=%2Fv2%2Fdesk"]) {
      expect(await after("?code=good", broken), broken).toBe(`${ORIGIN}/`);
    }
  });
});
