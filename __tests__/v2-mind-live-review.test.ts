// What the second look at the live Mind found, and what each fix must not break.
// The vault, the accounts and every name are invented.

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const server = vi.hoisted(() => ({ open: vi.fn(), put: vi.fn() }));
const desk = vi.hoisted(() => ({ value: null as unknown }));
vi.mock("@/app/v2/_desk/desk-data-provider", () => ({ useDeskData: () => desk.value }));

import { runCapture } from "@/app/lib/mcp/capture";
import { boardFor } from "@/app/lib/v2/mind/arrange";
import { boardFile } from "@/app/lib/v2/mind/board-file";
import { IDEA_SOURCE, bringUpToDate, ideaFrom, ideaPaths, ideaTitle, liveFirstBoard, refreshed, withFreshIdeas } from "@/app/lib/v2/mind/live";
import { linkOf } from "@/app/lib/v2/mind/links";
import { repointCard } from "@/app/lib/v2/mind/repoint";
import { linkConcern, moveCard, removeRegion } from "@/app/lib/v2/mind/store";
import type { MindScreenData, MindSet, VaultRole } from "@/app/lib/v2/mind/types";
import { MindProvider } from "@/app/v2/_components/mind/context";
import { FACE_COPY, faceOf } from "@/app/v2/_components/mind/faces";
import { LIVE_COPY } from "@/app/v2/_components/mind/live-copy";
import { MindBoardView, MindPane, refIsSecret } from "@/app/v2/_components/mind/mind-pane";
import { MindServerContext } from "@/app/v2/_components/mind/mind-server";

import { deepFreeze } from "./v2-mind-helpers";

const NOW = "2026-04-15T10:20:00-07:00";
const ZONE = "America/Phoenix";
const note = (path: string, role: VaultRole = "projects") => ({
  path,
  title: path.split("/").pop()!.replace(".md", ""),
  role,
  touchedAt: null,
  nextStep: null,
});
const group = (id: string, name: string) => ({ id, name, color: "#34d399", openCount: 2, nextTask: `${name} next`, calendarId: null });
function source(extra: Partial<MindScreenData> = {}): MindScreenData {
  const base = { vaultReadAt: NOW, concerns: [], groups: [], ideas: [], account: "a1", ...extra };
  return deepFreeze({ ...base, initial: liveFirstBoard(base) });
}
const trayGroups = (set: MindSet) => set.tray.flatMap((ref) => (ref.kind === "group" ? [ref.id] : []));
const cardIds = (set: MindSet) => set.cards.map((card) => card.id);

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  server.put.mockReset().mockResolvedValue({ ok: false, why: "failed" });
  File.prototype.text ??= function (this: File) {
    return new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.readAsText(this);
    });
  };
});
afterEach(cleanup);

describe("a group whose note is gone", () => {
  const groups = [group("g1", "Zine")];
  const before = source({ concerns: [note("Projects/Zine.md"), note("Areas/Garden.md", "areas")], groups });
  const linked = deepFreeze(linkConcern(boardFor(null, before), "Projects/Zine.md", "g1").set);
  const renamed = source({ concerns: [note("Projects/Night market.md"), note("Areas/Garden.md", "areas")], groups });

  test("comes back to the tray, once, when the note was deleted or renamed", () => {
    expect(trayGroups(linked)).toEqual([]);
    const set = refreshed(linked, renamed);
    expect(trayGroups(set)).toEqual(["g1"]);
    expect(refreshed(set, renamed)).toBe(set);
  });

  test("stays put while the notes or the groups cannot be read", () => {
    expect(bringUpToDate(linked, source({ vaultReadAt: null, vault: "unread", groups }))).toEqual(linked);
    expect(trayGroups(refreshed(linked, { ...renamed, groups: [], groupsUnread: true }))).toEqual([]);
  });

  test("goes along when the person finds the note, and leaves the tray again", () => {
    const set = refreshed(linked, renamed);
    const found = refreshed(repointCard(set, "concern:Projects/Zine.md", "Projects/Night market.md").set, renamed);
    expect(linkOf(found, "Projects/Night market.md")).toEqual({ state: "confirmed", group: "g1" });
    expect(trayGroups(found)).toEqual([]);
    expect(cardIds(found)).not.toContain("group:g1");
  });

  test("is not named in room view when the note was a person's", () => {
    const people = source({ concerns: [note("People/Mira Okafor.md", "people")], groups: [group("g2", "Mira Okafor")] });
    const without = source({ groups: [group("g2", "Mira Okafor")] });
    const set = refreshed(boardFor(null, people), without);
    expect(trayGroups(set)).toEqual(["g2"]);
    expect(refIsSecret(set, without, { kind: "group", id: "g2" })).toBe(true);
    expect(refIsSecret(set, without, { kind: "group", id: "g9" })).toBe(false);
  });
});

describe("the first notes to arrive on a board saved without them", () => {
  test("take over the groups they are linked to, and never one the person placed", () => {
    const groups = [group("g1", "Zine"), group("g2", "House"), group("g3", "Garden")];
    const without = source({ vaultReadAt: null, vault: "unread", groups });
    const saved = deepFreeze(moveCard(boardFor(null, without), "group:g3", "projects", 0).set);
    const set = refreshed(saved, source({ concerns: [note("Projects/Zine.md"), note("Areas/Garden.md", "areas")], groups }));
    expect(linkOf(set, "Projects/Zine.md")).toEqual({ state: "suggested", group: "g1" });
    expect(cardIds(set)).toContain("concern:Projects/Zine.md");
    expect(cardIds(set)).not.toContain("group:g1");
    expect(cardIds(set)).toEqual(expect.arrayContaining(["group:g2", "group:g3"]));
    expect(trayGroups(set)).toEqual([]);
  });
});

describe("notes that arrive when their region was taken away", () => {
  test("leave the group's card on the board, since they only wait in the tray", () => {
    const groups = [group("g1", "Zine")];
    const without = source({ vaultReadAt: null, vault: "unread", groups });
    const saved = deepFreeze(removeRegion(boardFor(null, without), "projects").set);
    const data = source({ concerns: [note("Projects/Zine.md"), note("Areas/Garden.md", "areas")], groups });
    const set = refreshed(saved, data);
    expect(set.tray).toContainEqual({ kind: "concern", path: "Projects/Zine.md" });
    expect(cardIds(set)).toEqual(expect.arrayContaining(["group:g1", "concern:Areas/Garden.md"]));
    expect(cardIds(refreshed(set, data))).toContain("group:g1");
  });
});

describe("a thought", () => {
  const ALL = [
    "bus timetable",
    "\u{1F600}".repeat(60),
    "caf\u00e9 \u{1F468}\u200D\u{1F469}\u200D\u{1F467} ".repeat(20),
    "# not a title\n\n- one\n- two",
    "---\nsource: elsewhere\n---\nwords",
  ];

  test("makes the whole trip: the real capture writes it, and the board reads the same words back", async () => {
    for (const text of ALL) {
      let written: { path: string; body: string } | null = null;
      const github = (async (url: string, init: RequestInit) => {
        const path = decodeURIComponent(new URL(url).pathname.split("/contents/")[1]);
        const { content } = JSON.parse(String(init.body)) as { content: string };
        written = { path, body: Buffer.from(content, "base64").toString("utf8") };
        return new Response("{}", { status: 201 });
      }) as typeof fetch;
      const raw = { title: ideaTitle(text), summary_markdown: text, source: IDEA_SOURCE };
      const result = await runCapture({ repo: "a/b", branch: "main", token: "t" }, raw, new Date(NOW), ZONE, github);
      expect(result).toMatchObject({ ok: true });
      const { path, body } = written as unknown as { path: string; body: string };
      expect(ideaPaths([path])).toEqual([path]);
      expect(ideaFrom(path, body, ZONE)?.text).toBe(text.trim());
    }
  });

  test("just saved still waits in the tray when the list of notes is a moment behind", () => {
    const written = [{ id: "i1", path: "Inbox/2026-04-15 1020 Thought - bus.md", text: "bus", at: "2026-04-15T17:19:58.000Z" }];
    const saved = deepFreeze({ ...boardFor(null, source()), tray: [{ kind: "idea" as const, id: "i1", text: "bus", path: null }] });
    expect(refreshed(saved, withFreshIdeas(source(), written)).tray).toHaveLength(1);
  });
});

describe("a thought whose save was never confirmed", () => {
  const path = "Inbox/2026-04-15 0930 Thought - bus.md";
  const own = (id: string, text = "bus") => ({ kind: "idea" as const, id, text, path: null });
  const data = source({ ideas: [{ path, text: "bus", capturedAt: NOW }] });

  test("is known by its words when the vault has it, so it is not saved twice", () => {
    const set = refreshed(deepFreeze({ ...boardFor(null, source()), tray: [own("i1")] }), data);
    expect(set.tray).toEqual([{ ...own("i1"), path }]);
    expect(refreshed(set, data)).toBe(set);
  });

  test("the same words put down twice are two thoughts, and other words stay as they are", () => {
    const set = refreshed(deepFreeze({ ...boardFor(null, data), tray: [{ ...own("i1"), path }, own("i2"), own("i3", "tram")] }), data);
    expect(set.tray).toEqual([{ ...own("i1"), path }, own("i2"), own("i3", "tram")]);
  });
});

describe("a card while the groups cannot be read", () => {
  test("never says there are no tasks", () => {
    const data = source({ concerns: [note("Projects/Zine.md")], groups: [group("g1", "Zine")] });
    const set = boardFor(null, data);
    const blind = { ...data, groups: [], groupsUnread: true };
    const face = faceOf({ kind: "concern", path: "Projects/Zine.md" }, set, blind, NOW);
    expect(face.lines).toEqual([FACE_COPY.groupUnread]);
    expect(face.unlinked).toBe(false);
  });
});

describe("the pane", () => {
  const putDown = (text: string) => {
    fireEvent.change(screen.getByLabelText("Put it down"), { target: { value: text } });
    fireEvent.click(screen.getByRole("button", { name: "Put it down" }));
  };

  test("another account on the same open page gets nothing of the last one: no thought, no Undo", async () => {
    server.put.mockResolvedValue({ ok: true, path: "Inbox/2026-04-15 1021 Thought - mine.md", at: "2026-04-15T17:21:00.000Z" });
    const shown = (mind: MindScreenData) => ({ mind, today: { input: { now: NOW } } });
    const calls = { openMindNote: server.open, putThoughtDown: server.put };
    const tree = () =>
      createElement(MindServerContext.Provider, { value: calls }, createElement(MindProvider, null, createElement(MindPane)));
    desk.value = shown(source({ account: "one" }));
    const { rerender } = render(tree());
    await act(async () => putDown("only mine"));
    screen.getByText("only mine");
    desk.value = shown(source({ account: "two" }));
    rerender(tree());
    expect(screen.queryByText("only mine")).toBeNull();
    fireEvent.click(document.querySelector("[data-mind-undo]")!);
    expect(window.localStorage.getItem("mb-v2-mind:two")).toBeNull();
  });

  test("a long tray opens on what came in: a freed group and today's note, not the oldest of the pile", () => {
    const shelf = Array.from({ length: 300 }, (_, i) => note(`Topics/Shelf ${i}.md`, "topics"));
    const groups = [group("g1", "Zine")];
    const before = source({ concerns: [...shelf, note("Projects/Zine.md")], groups });
    window.localStorage.setItem("mb-v2-mind:a1", JSON.stringify(boardFor(null, before)));
    const today = { ...note("Topics/New today.md", "topics"), touchedAt: "2026-04-15T00:00:00-07:00" };
    render(createElement(MindProvider, null, createElement(MindBoardView, { data: source({ concerns: [...shelf, today], groups }), now: NOW })));
    const rows = [...document.querySelectorAll<HTMLElement>("[data-mind-tray-item]")].map((row) => row.dataset.mindTrayItem);
    expect(rows.slice(0, 2)).toEqual(["group:g1", "concern:Topics/New today.md"]);
  });

  test("a board from a file never takes words that are only in this browser", async () => {
    const data = source();
    const { container } = render(createElement(MindProvider, null, createElement(MindBoardView, { data, now: NOW })));
    await act(async () => putDown("only here"));
    const file = new File([boardFile(data.initial!, "a1", NOW)], "b.json");
    fireEvent.change(container.querySelector('input[type="file"]')!, { target: { files: [file] } });
    await screen.findByText(LIVE_COPY.fileOpened);
    const saved = JSON.parse(window.localStorage.getItem("mb-v2-mind:a1")!) as MindSet;
    expect(saved.tray).toContainEqual({ kind: "idea", id: expect.any(String), text: "only here", path: null });
  });
});
