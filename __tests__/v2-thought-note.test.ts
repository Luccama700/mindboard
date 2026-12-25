// @vitest-environment node
// A thought from the board and the note it becomes: one note however many times
// it is sent, named by the account's clock, and read back as the moment it was
// put down. GitHub is a fake that keeps files as the real one does.

import type { SupabaseClient } from "@supabase/supabase-js";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("@/utils/supabase/service", () => ({ createServiceClient: () => ({}) }));
vi.mock("@/app/lib/brain/vault", () => ({
  readVaultCredentials: async () => ({ repo: "someone/notes", branch: "main", token: "tok" }),
  revalidateVaultTree: () => {},
}));

import { captureToBrainFor } from "@/app/lib/mcp/brain";
import { ideaFrom, ideaTitle } from "@/app/lib/v2/mind/live";
import { steadyZone } from "@/app/lib/v2/view/zone";

const files = new Map<string, string>();
/** Called before GitHub acts on a request; an answer from here is given instead. */
let before: (method: string, path: string) => Response | undefined;
/** Called once a file is there: the answer to a write can be lost. */
let after: () => void;

beforeEach(() => {
  files.clear();
  before = () => undefined;
  after = () => {};
  vi.stubGlobal("fetch", async (url: string, init: RequestInit = {}) => {
    const method = init.method ?? "GET";
    const path = decodeURIComponent(new URL(url).pathname.split("/contents/")[1]);
    const instead = before(method, path);
    if (instead !== undefined) return instead;
    if (method === "GET") return files.has(path) ? new Response(files.get(path)) : new Response(null, { status: 404 });
    if (files.has(path)) return new Response(null, { status: 422 });
    files.set(path, Buffer.from(JSON.parse(String(init.body)).content, "base64").toString("utf8"));
    after();
    return new Response("{}", { status: 201 });
  });
});
afterEach(() => vi.unstubAllGlobals());

const settings = (timezone: string | null) =>
  ({
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: timezone === null ? null : { timezone } }) }) }) }),
  }) as unknown as SupabaseClient;
const put = (text: string, at?: Date, timezone: string | null = "America/Vancouver") =>
  captureToBrainFor(settings(timezone), "user-1", { title: ideaTitle(text), summary_markdown: text, source: "board" }, at);

const AT = new Date("2028-01-13T05:30:00Z");
const NAME = "Inbox/2028-01-12 2230 Thought - blue glaze, twice.md";

describe("a thought sent twice", () => {
  test("is one note when the first try landed and its answer was lost", async () => {
    after = () => {
      throw new TypeError("connection lost");
    };
    expect((await put("blue glaze, twice", AT)).ok).toBe(false);
    after = () => {};
    expect(await put("blue glaze, twice", AT)).toMatchObject({ ok: true, value: { path: NAME } });
    expect([...files.keys()]).toEqual([NAME]);
  });

  test("is one note when the two tries race for the branch", async () => {
    let races = 0;
    before = (method) => (method === "PUT" && races++ === 0 ? new Response(null, { status: 409 }) : undefined);
    expect(await put("blue glaze, twice", AT)).toMatchObject({ ok: true, value: { path: NAME } });
    expect(await put("blue glaze, twice", AT)).toMatchObject({ ok: true, value: { path: NAME } });
    expect(files.size).toBe(1);
  });

  test("is one note when the second try overtakes the first", async () => {
    let held = false;
    let release = () => {};
    const slow = new Promise<void>((resolve) => (release = resolve));
    const real = fetch;
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      if (init?.method === "PUT" && !held) {
        held = true;
        await slow;
      }
      return real(url, init);
    });
    const first = put("blue glaze, twice", AT);
    await vi.waitFor(() => expect(held).toBe(true));
    expect(await put("blue glaze, twice", AT)).toMatchObject({ ok: true, value: { path: NAME } });
    release();
    expect(await first).toMatchObject({ ok: true, value: { path: NAME } });
    expect([...files.keys()]).toEqual([NAME]);
  });

  test("writes nothing when nobody can say whose note is there", async () => {
    await put("blue glaze, twice", AT);
    before = (method) => (method === "GET" ? new Response(null, { status: 500 }) : undefined);
    expect((await put("blue glaze, twice", AT)).ok).toBe(false);
    expect(files.size).toBe(1);
  });

  test("never takes another note for its own", async () => {
    files.set(NAME, "somebody's other words");
    const beside = NAME.replace(".md", " -2.md");
    expect(await put("blue glaze, twice", AT)).toMatchObject({ ok: true, value: { path: beside } });
    expect(await put("blue glaze, twice", AT)).toMatchObject({ ok: true, value: { path: beside } });
    expect(files.size).toBe(2);
  });

  test("a branch that is always busy is a failed save, not an endless one", async () => {
    before = () => new Response(null, { status: 409 });
    expect((await put("blue glaze, twice", AT)).ok).toBe(false);
  });
});

describe("the name of the note", () => {
  test.each([
    ["Vancouver in summer", "America/Vancouver", "2026-07-16T05:30:00Z", "2026-07-15 2230", "2026-07-16T02:30:00-03:00"],
    ["Vancouver in winter", "America/Vancouver", "2028-01-13T05:30:00Z", "2028-01-12 2230", "2028-01-13T02:30:00-03:00"],
    ["an account with no zone", null, "2028-01-13T05:30:00Z", "2028-01-13 0530", "2028-01-13T02:30:00-03:00"],
  ])("is the account's clock, and comes back as the same moment in Sao Paulo: %s", async (_what, zone, at, stamp, here) => {
    const saved = await put("blue glaze", new Date(at), zone);
    const path = saved.ok ? saved.value.path : "";
    expect(path).toBe(`Inbox/${stamp} Thought - blue glaze.md`);
    const idea = ideaFrom(path, files.get(path)!, "America/Sao_Paulo", steadyZone(zone ?? "UTC"));
    expect(idea).toEqual({ path, text: "blue glaze", capturedAt: here });
  });
});
