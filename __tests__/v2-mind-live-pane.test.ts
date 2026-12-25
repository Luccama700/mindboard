// The Mind pane on an account's own data: the reader, a thought written to the
// vault, the long tray, a board per account, and the board as a file. The
// server is a fake; every name is invented.

import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";

const server = vi.hoisted(() => ({ open: vi.fn(), put: vi.fn() }));

import { boardFile, readBoardFile } from "@/app/lib/v2/mind/board-file";
import { liveFirstBoard } from "@/app/lib/v2/mind/live";
import { findNotePath, pathOfLink } from "@/app/lib/v2/mind/note";
import type { MindScreenData, MindSet, VaultRole } from "@/app/lib/v2/mind/types";
import { MindProvider } from "@/app/v2/_components/mind/context";
import { lightLevel, touchedLabel } from "@/app/v2/_components/mind/faces";
import { FILE_WHY, LIVE_COPY, NOTE_WHY, THOUGHT_WHY } from "@/app/v2/_components/mind/live-copy";
import { ReaderMissing } from "@/app/v2/_components/mind/live-parts";
import { MindBoardView, TRAY_FIRST } from "@/app/v2/_components/mind/mind-pane";
import { MindServerContext } from "@/app/v2/_components/mind/mind-server";

const NOW = "2026-04-15T10:20:00-07:00";
const concern = (path: string, role: VaultRole = "projects") => ({
  path,
  title: path.split("/").pop()!.replace(".md", ""),
  role,
  touchedAt: "2026-04-14T00:00:00-07:00",
  nextStep: null,
});
function live(extra: Partial<MindScreenData> = {}): MindScreenData {
  const parts = {
    vaultReadAt: NOW,
    concerns: [concern("Projects/Zine.md"), concern("People/Mira Okafor.md", "people")],
    groups: [{ id: "g-1", name: "Zine", color: "#34d399", openCount: 2, nextTask: "Print proofs", calendarId: null }],
    ideas: [],
    account: "acct-one",
    ...extra,
  };
  return { ...parts, initial: liveFirstBoard(parts) };
}
const KEY = "mb-v2-mind:acct-one";
const saved = (key = KEY): MindSet => JSON.parse(window.localStorage.getItem(key) ?? "null");
const mount = (data: MindScreenData) =>
  render(
    createElement(
      MindServerContext.Provider,
      { value: { openMindNote: server.open, putThoughtDown: server.put } },
      createElement(MindProvider, null, createElement(MindBoardView, { data, now: NOW })),
    ),
  );
const menuOf = (title: string) => {
  fireEvent.click(screen.getByRole("button", { name: `Card menu: ${title}` }));
  return screen.getByRole("menu");
};
const putDown = (text: string) => {
  fireEvent.change(screen.getByLabelText("Put it down"), { target: { value: text } });
  fireEvent.click(screen.getByRole("button", { name: "Put it down" }));
};

// The reader is loaded when a note is first opened. On a busy machine that alone
// can outlast a findBy, so it is fetched once here.
beforeAll(async () => void (await import("@/app/v2/_components/mind/note-reader")), 60_000);
beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  server.open.mockReset();
  server.put.mockReset().mockResolvedValue({ ok: false, why: "failed" });
  // jsdom's File has no text(), which every browser has.
  File.prototype.text ??= function (this: File) {
    return new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.readAsText(this);
    });
  };
});
afterEach(cleanup);

describe("the reader", () => {
  test("opens a card's note, follows a link in it and comes back, and Esc closes it", async () => {
    server.open.mockImplementation(async (path: string) => ({
      ok: true,
      path,
      moved: false,
      updated: null,
      cut: false,
      markdown: path.includes("Zine")
        ? "# Zine\n\nAsk [Mira](/brain/note/People/Mira%20Okafor) about ![proof](https://example.com/p.png) <script>x</script>"
        : "A printer.",
    }));
    mount(live());
    fireEvent.click(within(menuOf("Zine")).getByText(LIVE_COPY.openNote));
    const reader = await screen.findByRole("dialog", { name: "Zine" });
    expect(server.open).toHaveBeenCalledWith("Projects/Zine.md");
    await within(reader).findByText("Mira");
    expect(reader.querySelector("img, script")).toBeNull();
    expect(within(reader).getByText(LIVE_COPY.inBrain).getAttribute("href")).toBe("/brain/note/Projects/Zine");

    fireEvent.click(within(reader).getByText("Mira"));
    await screen.findByText("A printer.");
    expect(server.open).toHaveBeenLastCalledWith("People/Mira Okafor.md");
    fireEvent.click(screen.getByRole("button", { name: LIVE_COPY.back }));
    await screen.findByRole("dialog", { name: "Zine" });

    // A key pressed in the reader is the reader's: "z" undoes nothing behind it.
    const before = window.localStorage.getItem(KEY);
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "z" });
    expect(window.localStorage.getItem(KEY)).toBe(before);
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect((document.activeElement as HTMLElement).dataset.mindCard).toBe("concern:Projects/Zine.md");
  });

  test("says why a note did not open, and where one is now", async () => {
    server.open.mockRejectedValueOnce(new Error("offline"));
    mount(live());
    fireEvent.click(within(menuOf("Zine")).getByText(LIVE_COPY.openNote));
    await screen.findByText(NOTE_WHY.failed);
    server.open.mockResolvedValueOnce({ ok: true, path: "Archive/Zine.md", moved: true, updated: null, cut: false, markdown: "x" });
    fireEvent.click(screen.getByRole("button", { name: LIVE_COPY.again }));
    await screen.findByText("This note is now at Archive/Zine.");
  });

  test("a reader that did not load leaves a way to the note, and closes", () => {
    const onClose = vi.fn();
    render(createElement(ReaderMissing, { path: "Projects/Zine.md", onClose }));
    expect(screen.getByText(LIVE_COPY.inBrain).getAttribute("href")).toBe("/brain/note/Projects/Zine");
    fireEvent.click(screen.getByRole("button", { name: LIVE_COPY.close }));
    expect(onClose).toHaveBeenCalled();
  });

  test("the sample offers neither the reader nor the old tasks page, and writes nothing", () => {
    const data = { ...live(), account: undefined, sample: true };
    mount(data);
    const menu = menuOf("Zine");
    expect(within(menu).queryByText(LIVE_COPY.openNote)).toBeNull();
    expect(within(menu).queryByText(LIVE_COPY.openTasks)).toBeNull();
    putDown("only here");
    expect(server.put).not.toHaveBeenCalled();
  });

  test("a card with a group links to its tasks in the old app", () => {
    mount(live());
    expect(within(menuOf("Zine")).getByText(LIVE_COPY.openTasks).getAttribute("href")).toBe("/tasks?group=g-1");
  });
});

describe("put it down", () => {
  const path = "Inbox/2026-04-15 1021 Thought - bus.md";

  test("keeps the words on the board first, then writes them once, and Undo cannot lose the note", async () => {
    let answer: (value: unknown) => void = () => {};
    server.put.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    mount(live());
    putDown("bus timetable");
    expect(saved().tray).toContainEqual({ kind: "idea", id: expect.any(String), text: "bus timetable", path: null });
    screen.getByText(LIVE_COPY.saving);
    await act(async () => answer({ ok: true, path, at: "2026-04-15T17:21:00.000Z" }));
    screen.getByText(LIVE_COPY.saved);
    expect(document.querySelector("[data-mind-unsaved]")).toBeNull();
    expect(server.put).toHaveBeenCalledTimes(1);

    fireEvent.click(document.querySelector("[data-mind-undo]")!);
    expect(screen.getAllByText("bus timetable")).toHaveLength(1);
    expect(document.querySelector("[data-mind-unsaved]")).toBeNull();
    // And after a reload.
    cleanup();
    mount(live());
    expect(screen.getAllByText("bus timetable")).toHaveLength(1);
  });

  test("a thought the vault did not take stays, says so, and can be sent again", async () => {
    server.put.mockResolvedValueOnce({ ok: false, why: "refused" });
    mount(live());
    putDown("bus timetable");
    await screen.findByText(THOUGHT_WHY.refused);
    screen.getByText("bus timetable");
    server.put.mockResolvedValueOnce({ ok: true, path, at: "2026-04-15T17:21:00.000Z" });
    fireEvent.click(screen.getByRole("button", { name: LIVE_COPY.saveNow }));
    await screen.findByText(LIVE_COPY.saved);
    // Both tries say when it was first put down: that is how the vault knows it is one thought.
    const [first, second] = server.put.mock.calls;
    expect(first).toEqual(["bus timetable", "acct-one", expect.stringMatching(/^\d{4}-\d{2}-\d{2}T.*Z$/)]);
    expect(second).toEqual(first);
  });
});

describe("what could not be read", () => {
  test("a vault that is not connected offers to connect it, and the groups are there", () => {
    mount(live({ vaultReadAt: null, vault: "not-connected", concerns: [] }));
    expect(screen.getByText(LIVE_COPY.connect).getAttribute("href")).toBe("/brain");
    screen.getByText("Print proofs");
  });

  test("a group that could not be read is not called deleted", () => {
    const first = live({ concerns: [] });
    window.localStorage.setItem(KEY, JSON.stringify(first.initial));
    mount({ ...first, groups: [], groupsUnread: true });
    screen.getByText(LIVE_COPY.groupsUnread);
    expect(screen.queryByText("This was deleted")).toBeNull();
    expect(document.querySelector('[data-mind-card="group:g-1"]')?.getAttribute("data-state")).toBe("unread");
  });
});

describe("a long tray", () => {
  test("shows a few of several hundred, finds one by name, and a new thought is seen to land", async () => {
    server.put.mockResolvedValue({ ok: false, why: "failed" });
    mount(live({ concerns: Array.from({ length: 400 }, (_, i) => concern(`Topics/Note ${i}.md`, "topics")) }));
    const rows = () => document.querySelectorAll("[data-mind-tray-item]").length;
    expect(rows()).toBe(TRAY_FIRST);
    fireEvent.change(screen.getByLabelText(LIVE_COPY.findInTray), { target: { value: "note 399" } });
    expect(rows()).toBe(1);
    fireEvent.change(screen.getByLabelText(LIVE_COPY.findInTray), { target: { value: "" } });
    putDown("bus timetable");
    await waitFor(() => screen.getByText(THOUGHT_WHY.failed));
    screen.getByText("bus timetable");
    expect(rows()).toBe(TRAY_FIRST);
  });
});

describe("a board per account, and as a file", () => {
  test("two accounts in one browser never share a board", () => {
    mount(live());
    putDown("mine");
    cleanup();
    mount(live({ account: "acct-two" }));
    expect(screen.queryByText("mine")).toBeNull();
    expect(window.localStorage.getItem("mb-v2-mind")).toBeNull();
  });

  test("a file opens as one step Undo takes back, and a wrong one changes nothing", async () => {
    const { container } = mount(live());
    const other = live().initial!;
    const moved: MindSet = { ...other, regions: other.regions.map((r) => (r.id === "projects" ? { ...r, name: "making" } : r)) };
    const input = container.querySelector<HTMLInputElement>('input[type="file"]')!;
    const choose = (text: string) => fireEvent.change(input, { target: { files: [new File([text], "b.json")] } });
    choose("{}");
    await screen.findByText(FILE_WHY["not-a-board"]);
    expect(window.localStorage.getItem(KEY)).toBeNull();
    choose(boardFile(moved, "acct-one", NOW));
    await screen.findByText(LIVE_COPY.fileOpened);
    expect(saved().regions.map((r) => r.name)).toContain("making");
    fireEvent.click(document.querySelector("[data-mind-undo]")!);
    expect(saved().regions.map((r) => r.name)).not.toContain("making");
  });

  test("a file comes back exactly, and another account's or a newer build's is refused", () => {
    const set = live().initial!;
    expect(readBoardFile(boardFile(set, "a", NOW), "a")).toEqual({ ok: true, set });
    expect(readBoardFile(boardFile(set, "a", NOW), "b")).toEqual({ ok: false, why: "other-account" });
    const newer = JSON.parse(boardFile(set, "a", NOW));
    newer.board.version = 9;
    expect(readBoardFile(JSON.stringify(newer), "a")).toEqual({ ok: false, why: "newer" });
    expect(readBoardFile("not json", "a")).toEqual({ ok: false, why: "not-a-board" });
  });
});

describe("small questions", () => {
  test("a day-only touch is told in days, on the reader's own day", () => {
    const day = "2026-04-15T00:00:00-07:00";
    expect(touchedLabel(day, "2026-04-16T06:30:00.000Z")).toBe("touched today");
    expect(lightLevel(day, "2026-04-16T06:30:00.000Z")).toBe(3);
    expect(touchedLabel(day, "2026-04-16T07:30:00.000Z")).toBe("touched 1d ago");
    expect(lightLevel(day, "2026-04-16T07:30:00.000Z")).toBe(2);
  });

  test("a note that moved is found by its name only when one note has it", () => {
    expect(findNotePath(["A/x.md", "B/y.md"], "A/x.md")).toEqual({ path: "A/x.md", moved: false });
    expect(findNotePath(["Archive/x.md", "B/y.md"], "A/x.md")).toEqual({ path: "Archive/x.md", moved: true });
    expect(findNotePath(["C/x.md", "B/x.md"], "A/x.md")).toBeNull();
    expect(pathOfLink("/brain/note/A/b%20c")).toBe("A/b c.md");
    expect(pathOfLink("/brain/note/%E0%A4%A")).toBeNull();
    expect(pathOfLink("https://example.com")).toBeNull();
  });

  test("every word is plain, with no long dash", () => {
    const words = [LIVE_COPY, NOTE_WHY, THOUGHT_WHY, FILE_WHY].flatMap((copy) => Object.values(copy));
    for (const line of words) expect(line).not.toMatch(/[\u2013\u2014]/);
  });
});
