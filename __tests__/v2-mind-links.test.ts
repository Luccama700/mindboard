// Lane D: a concern's link to its task group, suggested by name, confirmed,
// changed or cleared by the person, and never re-matched once they have.

import { describe, expect, test } from "vitest";

import {
  clearLink,
  concernOf,
  confirmLink,
  groupOf,
  linkOf,
  linkTo,
  linkableGroup,
  linkedGroups,
  normalizeName,
  suggestLinks,
} from "@/app/lib/v2/mind/links";
import type { MindConcern, MindGroup, MindSet } from "@/app/lib/v2/mind/types";

import { deepFreeze } from "./v2-mind-helpers";

const empty = (): MindSet => deepFreeze({ version: 1, regions: [], cards: [], tray: [], links: {}, muted: [] });
const concern = (path: string, title: string): MindConcern => ({ path, title, role: "projects", touchedAt: null, nextStep: null });
const group = (id: string, name: string): MindGroup => ({ id, name, color: "#fff", openCount: 0, nextTask: null, calendarId: null });

describe("normalizeName", () => {
  test("lowercase, accents and punctuation stripped, space folded", () => {
    expect(normalizeName("  Zine, Issue #2! ")).toBe("zine issue 2");
    expect(normalizeName("Café-Crème")).toBe("cafe creme");
    expect(normalizeName("Short   film")).toBe(normalizeName("short-film"));
  });
});

describe("suggestLinks", () => {
  test("suggests a link when the names match", () => {
    const set = suggestLinks(empty(), [concern("P/F.md", "Short film")], [group("g-film", "short film.")]);
    expect(linkOf(set, "P/F.md")).toEqual({ state: "suggested", group: "g-film" });
    expect(set.links).toEqual({ "P/F.md": "?g-film" });
  });

  test("only when it is unambiguous", () => {
    const twoGroups = suggestLinks(empty(), [concern("P/F.md", "Film")], [group("a", "film"), group("b", "Film")]);
    expect(twoGroups.links).toEqual({});
    const twoConcerns = suggestLinks(empty(), [concern("P/F.md", "Film"), concern("Q/F.md", "film")], [group("a", "film")]);
    expect(twoConcerns.links).toEqual({});
  });

  test("never re-matches a confirmed or cleared link, and is idempotent", () => {
    const concerns = [concern("P/F.md", "Film"), concern("P/G.md", "Garden")];
    const groups = [group("g-film", "Film"), group("g-garden", "Garden")];
    let set = linkTo(empty(), "P/F.md", "g-other");
    set = clearLink(set, "P/G.md");
    const next = suggestLinks(deepFreeze(set), concerns, groups);
    expect(next).toBe(set);
    const once = suggestLinks(empty(), concerns, groups);
    expect(suggestLinks(deepFreeze(once), concerns, groups)).toBe(once);
  });

  test("a group already linked to another concern is not suggested again", () => {
    const set = linkTo(empty(), "P/Other.md", "g-film");
    const next = suggestLinks(set, [concern("P/F.md", "Film")], [group("g-film", "Film")]);
    expect(linkOf(next, "P/F.md")).toEqual({ state: "none" });
  });

  test("a group id that looks like a stored state is never linked", () => {
    expect(linkableGroup("")).toBe(false);
    expect(linkableGroup("?x")).toBe(false);
    expect(suggestLinks(empty(), [concern("P/F.md", "Film")], [group("?x", "Film")]).links).toEqual({});
    expect(linkTo(empty(), "P/F.md", "?x").links).toEqual({});
  });
});

describe("the person's link actions", () => {
  test("confirm, change, clear", () => {
    let set = suggestLinks(empty(), [concern("P/F.md", "Film")], [group("g-film", "Film")]);
    set = confirmLink(deepFreeze(set), "P/F.md");
    expect(linkOf(set, "P/F.md")).toEqual({ state: "confirmed", group: "g-film" });
    expect(confirmLink(deepFreeze(set), "P/F.md")).toBe(set);
    set = linkTo(deepFreeze(set), "P/F.md", "g-two");
    expect(groupOf(set, "P/F.md")).toBe("g-two");
    set = clearLink(deepFreeze(set), "P/F.md");
    expect(linkOf(set, "P/F.md")).toEqual({ state: "cleared" });
    expect(groupOf(set, "P/F.md")).toBeNull();
  });

  test("a group links to one concern: linking it elsewhere clears the first", () => {
    let set = linkTo(empty(), "P/A.md", "g");
    set = linkTo(deepFreeze(set), "P/B.md", "g");
    expect(linkOf(set, "P/A.md")).toEqual({ state: "cleared" });
    expect(concernOf(set, "g")).toBe("P/B.md");
    expect([...linkedGroups(set)]).toEqual(["g"]);
  });
});
