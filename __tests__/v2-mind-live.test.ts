// The account's own Mind: what the paths, the notes and the rows become, and
// what a saved board does when the vault has changed under it. Invented content.

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { steadyZone } from "@/app/lib/v2/view/zone";
import { sanitizeCaptureTitle, captureFilePath, validateCapture } from "@/app/lib/mcp/capture";
import { boardFor, reconcile } from "@/app/lib/v2/mind/arrange";
import {
  FIRST_CARDS,
  bringUpToDate,
  concernFrom,
  concernPaths,
  followMoves,
  ideaFrom,
  ideaPaths,
  ideaTitle,
  liveFirstBoard,
  mindGroups,
  nextStepIn,
  withFreshIdeas,
  refreshed,
  type LiveGroupRow,
  type LiveTaskRow,
} from "@/app/lib/v2/mind/live";
import { linkOf } from "@/app/lib/v2/mind/links";
import { parseMindSet, serializeMindSet } from "@/app/lib/v2/mind/parse";
import { linkConcern, moveCard, muteConcern } from "@/app/lib/v2/mind/store";
import type { MindConcern, MindScreenData, VaultRole } from "@/app/lib/v2/mind/types";

import { deepFreeze } from "./v2-mind-helpers";

const ZONE = "America/Phoenix";
const NOW = "2026-04-15T10:20:00-07:00";

const note = (path: string, role: VaultRole = "projects", day: string | null = null): MindConcern => ({
  path,
  title: path.split("/").pop()!.replace(".md", ""),
  role,
  touchedAt: day === null ? null : `${day}T00:00:00-07:00`,
  nextStep: null,
});
const group = (id: string, name: string, openCount = 1) => ({
  id,
  name,
  color: "#fff",
  openCount,
  nextTask: null,
  calendarId: null,
});
function source(extra: Partial<MindScreenData> = {}): MindScreenData {
  const base = { vaultReadAt: NOW, concerns: [], groups: [], ideas: [], account: "a1", ...extra };
  return deepFreeze({ ...base, initial: liveFirstBoard(base) });
}

describe("which notes are concerns", () => {
  test("the four role folders, nested notes too, never a hub or another folder", () => {
    const found = concernPaths([
      "People/Mira Okafor.md",
      "People/People.md",
      "People/Old/Someone.md",
      "Projects/Zine.md",
      "Projects/Projects.md",
      "Projects/Zine/Zine.md",
      "Topics/clay/Glazes.md",
      "Areas/Garden.md",
      "Diary/2026-04-14.md",
      "Life/People/Nobody.md",
      "Zine.md",
      "Projects/picture.png",
    ]);
    expect(found.map((each) => [each.path, each.role])).toEqual([
      ["People/Mira Okafor.md", "people"],
      ["Projects/Zine.md", "projects"],
      ["Projects/Zine/Zine.md", "projects"],
      ["Topics/clay/Glazes.md", "topics"],
      ["Areas/Garden.md", "areas"],
    ]);
  });

  test("a note gives its day and the first line under Now, and a hub gives nothing", () => {
    const at = { path: "Projects/Zine.md", title: "Zine", role: "projects" as const };
    const text = "---\ntype: project\ncreated: 2026-01-02\nupdated: 2026-04-13\n---\n# Zine\nprivate words\n\n## Now (2026-04-12)\n\n- [ ] Print **two** proofs with [[Mira Okafor|Mira]]\n- later\n";
    expect(concernFrom(at, text, NOW, ZONE)).toEqual({
      ...at,
      touchedAt: "2026-04-13T00:00:00-07:00",
      nextStep: { text: "Print two proofs with Mira", on: "2026-04-12" },
    });
    expect(concernFrom(at, "---\ntype: hub\n---\n", NOW, ZONE)).toBeNull();
    expect(concernFrom(at, null, NOW, ZONE)).toEqual({ ...at, touchedAt: null, nextStep: null });
    expect(JSON.stringify(concernFrom(at, text, NOW, ZONE))).not.toContain("private words");
  });

  test("a person gives a day only, and a day that is not one, or not yet, is not believed", () => {
    const mira = { path: "People/Mira Okafor.md", title: "Mira Okafor", role: "people" as const };
    const read = (day: string) => concernFrom(mira, `---\nupdated: ${day}\n---\n## Now\nsomething private`, NOW, ZONE);
    expect(read("2026-04-13")?.nextStep).toBeNull();
    expect(read("2026-02-31")?.touchedAt).toBeNull();
    expect(read("2027-01-01")?.touchedAt).toBe("2026-04-15T00:00:00-07:00");
  });

  test("Now with nothing under it, or only in a code block, is no next step", () => {
    expect(nextStepIn("## Now\n\n## Later\nx")).toBeNull();
    expect(nextStepIn("```\n## Now\nx\n```\n")).toBeNull();
    expect(nextStepIn("## Nowhere\nx")).toBeNull();
  });
});

describe("thoughts", () => {
  test("a thought's title passes the capture's own rules and is found again by its path", () => {
    for (const text of ["../etc and: a/b?", "x".repeat(400), "...", "???", "wait...", "Try the blue glaze over the white slip, twice, on a tile that has already been fired once"]) {
      const title = ideaTitle(text);
      expect(validateCapture({ title, summary_markdown: text, source: "board" }).ok).toBe(true);
      const safe = sanitizeCaptureTitle(title);
      if (!safe.ok) throw new Error(safe.error);
      const stamp = { dateKey: "2026-04-15", timeKey: "0930", created: "" };
      for (const attempt of [1, 2]) expect(ideaPaths([captureFilePath(stamp, safe.value, attempt)])).toHaveLength(1);
    }
  });

  test("only the board's own notes are read as thoughts", () => {
    const path = "Inbox/2026-04-15 0930 Thought - Try the blue glaze.md";
    expect(ideaPaths([path, "Inbox/2026-04-15 0930 Morning report.md", "Projects/Zine.md"])).toEqual([path]);
    const read = ideaFrom(path, '---\ntype: capture\nsource: "board"\n---\n\nTry the blue glaze over the slip\n', ZONE);
    expect(read).toEqual({ path, text: "Try the blue glaze over the slip", capturedAt: "2026-04-15T09:30:00-07:00" });
    expect(ideaFrom(path, null, ZONE)?.text).toBe("Try the blue glaze");
    // Read in another country it is the same moment, told on the clock there.
    expect(ideaFrom(path, null, "America/Sao_Paulo", ZONE)?.capturedAt).toBe("2026-04-15T13:30:00-03:00");
    expect(ideaFrom(path, '---\nsource: "a phone"\n---\nx', ZONE)).toBeNull();
  });
});

describe("groups", () => {
  const row = (id: string, name: string, extra: Partial<LiveGroupRow> = {}): LiveGroupRow => ({
    id,
    name,
    color: "#34d399",
    archived: false,
    google_calendar_id: null,
    ...extra,
  });
  const task = (id: string, group_id: string | null, extra: Partial<LiveTaskRow> = {}): LiveTaskRow => ({
    id,
    title: id,
    group_id,
    due_date: null,
    due_time: null,
    status: "todo",
    ...extra,
  });

  test("count what is open, and the next task is the one started, then the one due first", () => {
    const [film, zine, empty] = mindGroups(
      [row("g0", "Empty"), row("g1", "Zine", { color: "red;x" }), row("g2", "Film"), row("g3", "Old", { archived: true })],
      [
        task("undated", "g2"),
        task("late", "g2", { due_date: "2026-04-20" }),
        task("soon", "g2", { due_date: "2026-04-16", due_time: "14:00:00" }),
        task("sooner", "g2", { due_date: "2026-04-16", due_time: "09:00:00" }),
        task("finished", "g2", { status: "done", due_date: "2026-04-01" }),
        task("begun", "g1", { status: "doing" }),
        task("dated", "g1", { due_date: "2026-04-01" }),
        task("nobody", null),
      ],
    );
    expect(film).toMatchObject({ name: "Film", openCount: 4, nextTask: "sooner", nextTaskId: "sooner" });
    expect(zine).toMatchObject({ name: "Zine", openCount: 2, nextTaskId: "begun" });
    expect(zine.color).toMatch(/^#/);
    expect(empty).toMatchObject({ name: "Empty", openCount: 0, nextTask: null, nextTaskId: null });
  });
});

describe("the first board", () => {
  test("several hundred notes: a few in each region, the rest in the tray, nothing lost", () => {
    const roles: VaultRole[] = ["projects", "areas", "topics", "people"];
    const concerns = Array.from({ length: 600 }, (_, i) =>
      note(`X${i % 4}/Note ${i}.md`, roles[i % 4], `2026-0${1 + (i % 3)}-${String(1 + (i % 28)).padStart(2, "0")}`),
    );
    const data = source({ concerns, groups: [group("g1", "Note 0"), group("g2", "Elsewhere"), group("g3", "Quiet", 0)] });
    const set = boardFor(null, data);
    for (const role of roles) {
      expect(set.cards.filter((card) => card.region === role)).toHaveLength(FIRST_CARDS[role]);
    }
    const on = new Set([...set.cards.map((card) => card.ref), ...set.tray].map((ref) => JSON.stringify(ref)));
    expect(concerns.every((each) => on.has(JSON.stringify({ kind: "concern", path: each.path })))).toBe(true);
    // The one with tasks behind it is on the board however old it is.
    expect(set.cards.some((card) => card.id === "concern:X0/Note 0.md")).toBe(true);
    expect(linkOf(set, "X0/Note 0.md")).toEqual({ state: "suggested", group: "g1" });
    expect(set.cards.filter((card) => card.region === "loose").map((card) => card.id)).toEqual(["group:g2"]);
    expect(set.tray).toContainEqual({ kind: "group", id: "g3" });
    expect(reconcile(set, data)).toBe(set);
    expect(serializeMindSet(parseMindSet(JSON.parse(serializeMindSet(set)))!)).toBe(serializeMindSet(set));
  });

  test("people are in a private region that starts closed", () => {
    const set = boardFor(null, source({ concerns: [note("People/Mira Okafor.md", "people")] }));
    expect(set.regions.find((region) => region.id === set.cards[0].region)).toMatchObject({
      role: "people",
      private: true,
      collapsed: true,
    });
  });
});

describe("a saved board when the vault has changed", () => {
  const before = source({ concerns: [note("Projects/Zine.md"), note("Projects/Film.md")], groups: [group("g1", "Print")] });
  const board = () => {
    let set = boardFor(null, before);
    set = linkConcern(set, "Projects/Zine.md", "g1").set;
    set = moveCard(set, "concern:Projects/Zine.md", "loose", 0).set;
    return deepFreeze(muteConcern(set, "Projects/Film.md").set);
  };

  test("a note that moved keeps its card, its link and its mute", () => {
    const after = source({
      concerns: [note("Areas/Zine.md", "areas"), note("Topics/film/Film.md", "topics")],
      groups: [group("g1", "Print")],
    });
    const set = reconcile(bringUpToDate(board(), after), after);
    expect(set.cards.find((card) => card.id === "concern:Areas/Zine.md")).toMatchObject({ region: "loose", placedBy: "user" });
    expect(linkOf(set, "Areas/Zine.md")).toEqual({ state: "confirmed", group: "g1" });
    expect(set.muted).toEqual(["Topics/film/Film.md"]);
    expect(set.tray).toEqual([]);
    expect(bringUpToDate(set, after)).toBe(set);
  });

  test("nothing is guessed: two notes of that name, one already on the board, or a vault that was not read", () => {
    const two = source({ concerns: [note("Areas/Zine.md", "areas"), note("Topics/Zine.md", "topics"), note("Projects/Film.md")] });
    expect(followMoves(board(), two).cards.map((card) => card.id)).toContain("concern:Projects/Zine.md");
    const unread = source({ vaultReadAt: null, vault: "unread" });
    expect(followMoves(board(), unread)).toEqual(board());
  });

  test("a card whose note is gone stays, and what waited in the tray for it goes", () => {
    const now = source({ concerns: [note("Projects/Film.md")] });
    const saved = deepFreeze({ ...board(), tray: [...board().tray, { kind: "concern" as const, path: "Projects/Lost.md" }, { kind: "group" as const, id: "gone" }, { kind: "idea" as const, id: "i1", text: "only here", path: null }] });
    const set = bringUpToDate(saved, now);
    expect(set.cards.map((card) => card.id)).toContain("concern:Projects/Zine.md");
    expect(set.tray).toEqual([{ kind: "idea", id: "i1", text: "only here", path: null }]);
    // Nothing is swept on the word of a source that did not answer.
    const silent = source({ vaultReadAt: null, vault: "unread", groupsUnread: true });
    expect(bringUpToDate(saved, silent)).toEqual(saved);
  });

  test("a board first saved without the notes gets them in its regions, once", () => {
    const without = source({ vaultReadAt: null, vault: "unread", groups: [group("g1", "Print"), group("g2", "House")] });
    const saved = deepFreeze(moveCard(boardFor(null, without), "group:g1", "projects", 0).set);
    const set = reconcile(bringUpToDate(saved, before), before);
    expect(set.cards.filter((card) => card.region === "projects").map((card) => card.id)[0]).toBe("group:g1");
    expect(set.cards.some((card) => card.id === "concern:Projects/Zine.md")).toBe(true);
    expect(set.tray.filter((ref) => ref.kind === "concern")).toEqual([]);
    expect(bringUpToDate(set, before)).toBe(set);
  });
});

describe("a thought this browser wrote down", () => {
  const path = "Inbox/2026-04-15 1021 Thought - bus.md";
  const written = [{ id: "i1", path, text: "bus", at: "2026-04-15T17:21:00.000Z" }];
  const idea = { kind: "idea" as const, id: "i1", text: "bus", path: null };

  test("points at its note, is offered once, and survives a source that is a moment old", () => {
    const old = withFreshIdeas(source(), written);
    const start = deepFreeze({ ...boardFor(null, source()), tray: [idea] });
    const set = refreshed(start, old);
    expect(set.tray).toEqual([{ ...idea, path }]);
    const later = source({ vaultReadAt: "2026-04-15T10:30:00-07:00", ideas: [{ path, text: "bus", capturedAt: NOW }] });
    expect(withFreshIdeas(later, written).ideas).toBe(later.ideas);
    expect(withFreshIdeas(later, [])).toBe(later);
    expect(reconcile(set, later)).toBe(set);
    // Filed away since: it no longer waits.
    const filed = source({ vaultReadAt: "2026-04-15T10:30:00-07:00" });
    expect(bringUpToDate(set, withFreshIdeas(filed, written)).tray).toEqual([]);
  });
});

// -------------------------------------------------------------- the loader

const vault = vi.hoisted(() => ({ credentials: vi.fn(), open: vi.fn() }));
vi.mock("@/app/lib/brain/vault", () => ({
  readVaultCredentials: vault.credentials,
  openVaultTree: vault.open,
  vaultTag: (id: string) => `vault:${id}`,
}));

describe("loadLiveMind", () => {
  const settings = vi.fn(async () => ({ data: null, error: null as object | null }));
  const eq = vi.fn(() => ({ maybeSingle: settings }));
  const client = { from: () => ({ select: () => ({ eq }) }) } as never;
  const rows = {
    groups: [{ id: "g1", name: "Zine", color: "#34d399", archived: false, google_calendar_id: null }],
    tasks: [],
  };
  const load = async (userId = "user-1", limits = {}, given: Parameters<typeof import("@/app/lib/v2/live/mind").loadLiveMind>[3] = rows) => {
    const { loadLiveMind } = await import("@/app/lib/v2/live/mind");
    return loadLiveMind({ userId, client }, NOW, { here: ZONE, account: ZONE }, given, limits);
  };
  beforeEach(() => {
    vault.credentials.mockReset().mockResolvedValue({ repo: "someone/secret-repo", branch: "main", token: "tok-123" });
    vault.open.mockReset();
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });
  afterEach(() => vi.restoreAllMocks());

  test("reads the vault of the viewer it was given, and hands back no secret", async () => {
    vault.open.mockResolvedValue({
      paths: ["Projects/Zine.md", "Diary/2026-04-14.md"],
      read: async (path: string) => (path.startsWith("Projects") ? "---\nupdated: 2026-04-14\n---\nsecret body" : "diary"),
    });
    const { mind, notes } = await load();
    expect(notes).toEqual([]);
    expect(vault.credentials).toHaveBeenCalledWith(client, "user-1");
    expect(vault.open.mock.calls[0][1]).toBe("vault:user-1");
    expect(mind.vaultReadAt).toBe(NOW);
    expect(mind.vault).toBeUndefined();
    expect(mind.concerns).toHaveLength(1);
    const sent = JSON.stringify(mind);
    for (const secret of ["tok-123", "secret-repo", "secret body", "Diary", "user-1"]) expect(sent).not.toContain(secret);
    const { mind: other } = await load("user-2");
    expect(other.account).not.toBe(mind.account);
  });

  test("a thought's name is a time on the account's clock, wherever the desk is read", async () => {
    const path = "Inbox/2028-01-12 2230 Thought - Try the blue glaze.md";
    vault.open.mockResolvedValue({ paths: [path], read: async () => null });
    const { loadLiveMind } = await import("@/app/lib/v2/live/mind");
    const { mind } = await loadLiveMind(
      { userId: "user-1", client },
      "2028-01-13T03:00:00-03:00",
      { here: "America/Sao_Paulo", account: steadyZone("America/Vancouver") },
      rows,
    );
    expect(mind.ideas.map((idea) => idea.capturedAt)).toEqual(["2028-01-13T02:30:00-03:00"]);
    expect(mind.vaultReadAt).toBe("2028-01-13T03:00:00-03:00");
  });

  test("not connected, not answering and too slow each leave the groups on the desk", async () => {
    vault.credentials.mockResolvedValueOnce(null);
    expect(await load()).toMatchObject({ mind: { vault: "not-connected", vaultReadAt: null, groups: [{ id: "g1" }] }, notes: [] });
    expect(eq).toHaveBeenLastCalledWith("user_id", "user-1");
    // A database that would not say is not a vault that was never connected.
    vault.credentials.mockResolvedValueOnce(null);
    settings.mockResolvedValueOnce({ data: null, error: {} });
    expect((await load()).mind.vault).toBe("unread");
    vault.open.mockRejectedValueOnce(new Error("someone/secret-repo said no"));
    expect(await load()).toMatchObject({ mind: { vault: "unread", groups: [{ id: "g1" }] }, notes: ["Your notes could not be read just now."] });
    expect(JSON.stringify(vi.mocked(console.warn).mock.calls)).not.toContain("secret-repo");
    vault.open.mockReturnValueOnce(new Promise(() => {}));
    expect(await load("user-1", { treeMs: 10 })).toMatchObject({ mind: { vault: "unread" } });
    const none = await load("user-1", { treeMs: 10 }, { ...rows, tasks: null });
    expect(none.mind).toMatchObject({ groupsUnread: true, groups: [] });
  });

  test("notes that do not come in time are cards with a name and no date", async () => {
    vault.open.mockResolvedValue({
      paths: ["Projects/Zine.md", "Areas/Garden.md"],
      read: (path: string) =>
        path.startsWith("Projects") ? Promise.resolve("---\nupdated: 2026-04-14\n---\n") : new Promise(() => {}),
    });
    const { mind, notes } = await load("user-1", { notesMs: 20 });
    expect(notes).toHaveLength(1);
    expect(mind.concerns.map((each) => [each.title, each.touchedAt])).toEqual([
      ["Zine", "2026-04-14T00:00:00-07:00"],
      ["Garden", null],
    ]);
  });
});
