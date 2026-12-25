// The two server actions behind the live Mind: whose vault they touch, and
// that the only write is the capture that already exists. Everything is a fake.

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const fake = vi.hoisted(() => ({
  user: null as { id: string } | null,
  capture: vi.fn(),
  credentials: vi.fn(),
  open: vi.fn(),
  shut: false,
}));
vi.mock("@/app/lib/v2/live-switch", () => ({
  get LIVE_DESK_OPEN() {
    return !fake.shut;
  },
}));
vi.mock("@/utils/supabase/server", () => ({
  createClient: async () => ({ auth: { getUser: async () => ({ data: { user: fake.user } }) } }),
}));
vi.mock("@/app/lib/mcp/brain", () => ({ captureToBrainFor: fake.capture }));
vi.mock("@/app/lib/brain/vault", () => ({
  readVaultCredentials: fake.credentials,
  openVaultTree: fake.open,
  vaultTag: (id: string) => `vault:${id}`,
}));

import { openMindNote, putThoughtDown } from "@/app/actions/mind";
import { THOUGHT_WHY } from "@/app/v2/_components/mind/live-copy";
import { mindAccount } from "@/app/lib/v2/live/account";

beforeEach(() => {
  fake.user = { id: "user-1" };
  fake.shut = false;
  fake.capture.mockReset();
  fake.credentials.mockReset().mockResolvedValue({ repo: "a/b", branch: "main", token: "tok-123" });
  fake.open.mockReset().mockResolvedValue({
    paths: ["Projects/Zine.md", "People/Mira Okafor.md"],
    read: async () => "---\nupdated: 2026-04-14\nsecret: yes\n---\nAsk [[Mira Okafor|Mira]] and [[Nobody]]",
  });
});

describe("signed out", () => {
  test("reads nothing and writes nothing", async () => {
    fake.user = null;
    expect(await openMindNote("Projects/Zine.md")).toEqual({ ok: false, why: "signed-out" });
    expect(await putThoughtDown("words")).toEqual({ ok: false, why: "signed-out" });
    expect(fake.credentials).not.toHaveBeenCalled();
    expect(fake.capture).not.toHaveBeenCalled();
  });
});

describe("with the desk shut", () => {
  test("neither reads nor writes, whoever is signed in", async () => {
    fake.shut = true;
    fake.capture.mockResolvedValue({ ok: true, value: { path: "Inbox/x.md", message: "" } });
    expect(await openMindNote("Projects/Zine.md")).toEqual({ ok: false, why: "failed" });
    expect(await putThoughtDown("words", mindAccount("user-1"))).toEqual({ ok: false, why: "failed" });
    expect(fake.credentials).not.toHaveBeenCalled();
    expect(fake.capture).not.toHaveBeenCalled();
  });
});

describe("a vault that never answers", () => {
  afterEach(() => {
    vi.useRealTimers();
  });
  const settled = async <T>(work: Promise<T>): Promise<T | "still waiting"> => {
    const race = Promise.race([work, new Promise<"still waiting">((resolve) => setTimeout(() => resolve("still waiting"), 20_000))]);
    await vi.advanceTimersByTimeAsync(20_000);
    return race;
  };

  test("leaves the reader with a sentence and a way to try again, not with a wait", async () => {
    vi.useFakeTimers();
    fake.open.mockReturnValue(new Promise(() => {}));
    expect(await settled(openMindNote("Projects/Zine.md"))).toEqual({ ok: false, why: "failed" });
  });

  test("a thought it may still take is not called unsaved", async () => {
    vi.useFakeTimers();
    fake.capture.mockReturnValue(new Promise(() => {}));
    expect(await settled(putThoughtDown("words"))).toEqual({ ok: false, why: "late" });
    expect(THOUGHT_WHY.late).toMatch(/Inbox/);
    expect(THOUGHT_WHY.late).not.toMatch(/not saved/i);
  });
});

describe("openMindNote", () => {
  test("opens a note of the signed in person's own vault, without its frontmatter", async () => {
    const note = await openMindNote("Projects/Zine.md");
    expect(fake.credentials.mock.calls[0][1]).toBe("user-1");
    expect(note).toEqual({
      ok: true,
      path: "Projects/Zine.md",
      moved: false,
      updated: "2026-04-14",
      markdown: "Ask [Mira](/brain/note/People/Mira%20Okafor) and [Nobody](#unresolved)",
      cut: false,
    });
  });

  test("answers why, and never with the provider's own words", async () => {
    expect(await openMindNote("Projects/Gone.md")).toEqual({ ok: false, why: "missing" });
    for (const odd of [null, 4, "", "x".repeat(5000), { path: "Projects/Zine.md" }]) {
      expect(await openMindNote(odd)).toEqual({ ok: false, why: "missing" });
    }
    fake.credentials.mockResolvedValueOnce(null);
    expect(await openMindNote("Projects/Zine.md")).toEqual({ ok: false, why: "not-connected" });
    fake.open.mockRejectedValueOnce(new Error("a/b tok-123"));
    expect(await openMindNote("Projects/Zine.md")).toEqual({ ok: false, why: "failed" });
  });
});

describe("putThoughtDown", () => {
  test("goes through the existing capture, for the signed in person, marked as the board's", async () => {
    fake.capture.mockResolvedValueOnce({ ok: true, value: { path: "Inbox/x.md", message: "" } });
    expect(await putThoughtDown("  bus timetable  ")).toEqual({ ok: true, path: "Inbox/x.md", at: expect.any(String) });
    expect(fake.capture).toHaveBeenCalledWith(expect.anything(), "user-1", {
      title: "Thought - bus timetable",
      summary_markdown: "bus timetable",
      source: "board",
    }, expect.any(Date));
  });

  test("tells the capture when it was first put down, and never believes a clock that is far off", async () => {
    fake.capture.mockResolvedValue({ ok: true, value: { path: "Inbox/x.md", message: "" } });
    const sent = async (first: unknown) => {
      await putThoughtDown("words", undefined, first);
      return fake.capture.mock.lastCall![3] as Date;
    };
    const ago = (ms: number) => new Date(Date.now() - ms).toISOString();
    const first = ago(3_600_000);
    expect(await sent(first)).toEqual(new Date(first));
    for (const bad of [ago(30 * 86_400_000), ago(-3_600_000), "soon", 7, null]) {
      expect(Math.abs((await sent(bad)).getTime() - Date.now()), String(bad)).toBeLessThan(5_000);
    }
  });

  test("never lands in the vault of somebody who signed in after the page was drawn", async () => {
    fake.capture.mockResolvedValue({ ok: true, value: { path: "Inbox/x.md", message: "" } });
    expect(await putThoughtDown("words", mindAccount("user-2"))).toEqual({ ok: false, why: "signed-out" });
    expect(fake.capture).not.toHaveBeenCalled();
    expect(await putThoughtDown("words", mindAccount("user-1"))).toMatchObject({ ok: true });
  });

  test("says which kind of no it was", async () => {
    const said = async (error: string) => {
      fake.capture.mockResolvedValueOnce({ ok: false, error });
      return (await putThoughtDown("x")) as { why: string };
    };
    expect((await said("vault not connected; set it up in /settings")).why).toBe("not-connected");
    expect((await said("vault token lacks Contents write permission on that repo")).why).toBe("refused");
    expect((await said("vault token was rejected by GitHub")).why).toBe("refused");
    expect((await said("could not reach GitHub")).why).toBe("failed");
    expect(await putThoughtDown("   ")).toEqual({ ok: false, why: "failed" });
    expect(await putThoughtDown({ text: "x" })).toEqual({ ok: false, why: "failed" });
  });
});
