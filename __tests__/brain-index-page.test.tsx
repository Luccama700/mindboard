import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";

import { buildResolver } from "@/app/lib/brain/parse";
import type { VaultCorpus, VaultNote } from "@/app/lib/brain/vault";

// The /brain index used to list six fixed folders, so Diary, Inbox, Reels and
// any new folder were hidden. Rendered against a sample corpus, every folder
// that holds a note must get a section.

const sample = vi.hoisted(() => ({ corpus: null as unknown }));

vi.mock("@/utils/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) },
  }),
}));

vi.mock("@/app/actions/brain", () => ({ refreshVault: async () => {} }));

vi.mock("@/app/lib/brain/vault", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/app/lib/brain/vault")>();
  return {
    ...real,
    getVaultSettings: async () => ({ repo: "example/vault", branch: "main" }),
    getVaultCorpus: async () => sample.corpus,
  };
});

import BrainPage from "@/app/brain/page";

function makeNote(path: string): VaultNote {
  const idx = path.indexOf("/");
  return {
    path,
    folder: idx === -1 ? "" : path.slice(0, idx),
    title: path.split("/").pop()!.replace(/\.md$/, ""),
    frontmatter: {},
    body: "",
    outgoing: [],
    backlinks: [],
  };
}

function makeCorpus(paths: string[]): VaultCorpus {
  const notes = paths.map(makeNote);
  const folders = new Map<string, VaultNote[]>();
  for (const note of notes) {
    folders.set(note.folder, [...(folders.get(note.folder) ?? []), note]);
  }
  return {
    notes: new Map(notes.map((note) => [note.path, note])),
    folders,
    resolve: buildResolver(paths),
  };
}

afterEach(() => cleanup());

describe("/brain index", () => {
  test("lists every vault folder, including ones outside the old fixed six", async () => {
    sample.corpus = makeCorpus([
      "Home.md",
      "People/Sample Person.md",
      "Topics/Stoicism.md",
      "Diary/2026-01-02.md",
      "Inbox/2026-01-02 0300 Quick note.md",
      "Reels/A sample reel.md",
      "Some New Folder/First note.md",
    ]);
    render(await BrainPage());

    for (const folder of ["people", "topics", "diary", "inbox", "reels", "some new folder"]) {
      expect(screen.getByText(folder, { exact: false, selector: "p" })).toBeTruthy();
    }
    for (const title of ["2026-01-02", "A sample reel", "First note"]) {
      expect(screen.getByRole("link", { name: title })).toBeTruthy();
    }
  });
});
