import { describe, expect, test } from "vitest";

import { folderSections } from "@/app/lib/brain/folders";

const note = (path: string) => ({ path });

describe("folderSections (the /brain index)", () => {
  test("every folder in the vault gets a section, not only the six known ones", () => {
    const folders = new Map([
      ["", [note("Home.md"), note("Readme.md")]],
      ["Topics", [note("Topics/Stoicism.md")]],
      ["People", [note("People/Sample Person.md")]],
      ["Diary", [note("Diary/2026-01-02.md")]],
      ["Inbox", [note("Inbox/2026-01-02 0300 Quick note.md")]],
      ["Daily Briefs", [note("Daily Briefs/2026-01-02.md")]],
      ["Archive", [note("Archive/Old.md")]],
    ]);
    const names = folderSections(folders).map(([name]) => name);
    expect(names).toEqual([
      "root",
      "People",
      "Topics",
      "Archive",
      "Daily Briefs",
      "Diary",
      "Inbox",
    ]);
  });

  test("a folder that appears later shows up without a code change", () => {
    const folders = new Map([["Some New Folder", [note("Some New Folder/A.md")]]]);
    expect(folderSections(folders).map(([name]) => name)).toEqual(["Some New Folder"]);
  });

  test("root leaves out Home.md and is skipped when nothing else is there", () => {
    const onlyHome = new Map([["", [note("Home.md")]]]);
    expect(folderSections(onlyHome)).toEqual([]);
    const withRoot = new Map([["", [note("Home.md"), note("Readme.md")]]]);
    expect(folderSections(withRoot)).toEqual([["root", [note("Readme.md")]]]);
  });

  test("every note in the corpus is listed in some section", () => {
    const folders = new Map([
      ["", [note("Home.md"), note("Readme.md")]],
      ["Courses", [note("Courses/Phil 101.md"), note("Courses/Canvas Reports/R.md")]],
      ["Reels", [note("Reels/A reel.md")]],
    ]);
    const listed = folderSections(folders).flatMap(([, notes]) => notes.map((n) => n.path));
    expect(listed.sort()).toEqual(
      ["Courses/Canvas Reports/R.md", "Courses/Phil 101.md", "Readme.md", "Reels/A reel.md"],
    );
  });
});
