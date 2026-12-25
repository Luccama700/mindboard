// Lane D: the sample mind. Invented, fixed, self-consistent, and set up for
// the tutorial's three moves.

import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, test } from "vitest";

import { sampleFixed } from "@/app/lib/v2/fixtures/sample-base";
import { SAMPLE_BUS_IDEA, SAMPLE_SHORT_FILM, sampleMind } from "@/app/lib/v2/fixtures/sample-mind";
import { boardFor } from "@/app/lib/v2/mind/arrange";
import { groupOf, linkOf } from "@/app/lib/v2/mind/links";
import { LOOSE, readMind, refKey, serializeMindSet, settle } from "@/app/lib/v2/mind/parse";
import { pileCard, placeFromTray } from "@/app/lib/v2/mind/store";
import type { MindSet } from "@/app/lib/v2/mind/types";

const sample = () => sampleMind();
const board = () => sample().initial as MindSet;

describe("the sample mind", () => {
  test("is the same every call, and a fresh object every call", () => {
    expect(sample()).toEqual(sample());
    expect(sample()).not.toBe(sample());
    expect(board().cards).not.toBe(board().cards);
  });

  test("about fourteen concerns, three ideas, four regions plus loose, one private and closed", () => {
    expect(sample().concerns).toHaveLength(14);
    const ideas = new Set([
      ...sample().ideas.map((idea) => idea.path),
      ...board().tray.filter((ref) => ref.kind === "idea").map((ref) => refKey(ref)),
    ]);
    expect(ideas.size).toBe(3);
    const regions = board().regions;
    expect(regions.map((region) => region.id)).toEqual(["making", "learning", "home", "people", LOOSE]);
    const priv = regions.filter((region) => region.private);
    expect(priv.map((region) => region.id)).toEqual(["people"]);
    expect(priv[0].collapsed).toBe(true);
  });

  test("its board is already settled and survives storage exactly", () => {
    const set = board();
    expect(settle(set)).toBe(set);
    const read = readMind(serializeMindSet(set));
    expect(read).toEqual({ kind: "board", set });
  });

  test("every card, tray item and link points at something the sample knows", () => {
    const data = sample();
    const set = board();
    const concerns = new Set(data.concerns.map((concern) => concern.path));
    const groups = new Set(data.groups.map((group) => group.id));
    const ideas = new Set(data.ideas.map((idea) => idea.path));
    for (const ref of [...set.cards.map((card) => card.ref), ...set.tray]) {
      if (ref.kind === "concern") expect(concerns.has(ref.path), ref.path).toBe(true);
      else if (ref.kind === "group") expect(groups.has(ref.id), ref.id).toBe(true);
      else if (ref.kind === "idea" && ref.path !== null) expect(ideas.has(ref.path), ref.path).toBe(true);
      else expect(ref.kind).toBe("idea");
    }
    for (const concernPath of Object.keys(set.links)) {
      expect(concerns.has(concernPath), concernPath).toBe(true);
      const group = groupOf(set, concernPath);
      if (group !== null) expect(groups.has(group), group).toBe(true);
    }
    for (const muted of set.muted) expect(concerns.has(muted)).toBe(true);
  });

  test("shows every link state", () => {
    const set = board();
    expect(linkOf(set, "Projects/Pottery class.md").state).toBe("confirmed");
    expect(linkOf(set, SAMPLE_SHORT_FILM).state).toBe("suggested");
    expect(linkOf(set, "Projects/Portfolio site.md").state).toBe("cleared");
    expect(linkOf(set, "Areas/Garden.md").state).toBe("none");
  });

  test("some groups carry calendars the sample day has events on", () => {
    const calendars = new Set(sampleFixed().map((event) => event.calendarId));
    const linked = sample().groups.filter((group) => group.calendarId !== null && calendars.has(group.calendarId));
    expect(linked.length).toBeGreaterThanOrEqual(2);
  });

  test("the tutorial's three moves work on it: file Short film in making, pile the idea on it", () => {
    const set = board();
    expect(set.cards.some((card) => card.region === "making" && refKey(card.ref) === `concern:${SAMPLE_SHORT_FILM}`)).toBe(false);
    const filed = placeFromTray(set, `concern:${SAMPLE_SHORT_FILM}`, "making", 0);
    expect(filed.event).toMatchObject({ kind: "place", region: "making" });
    const idea = filed.set.cards.find((card) => refKey(card.ref) === refKey(SAMPLE_BUS_IDEA));
    expect(idea?.region).toBe(LOOSE);
    const piled = pileCard(filed.set, idea?.id as string, `concern:${SAMPLE_SHORT_FILM}`);
    expect(piled.event).toMatchObject({ kind: "pile", onto: `concern:${SAMPLE_SHORT_FILM}` });
  });

  test("brought up to date on load, nothing on it moves and the new things wait in the tray", () => {
    const set = board();
    const shown = boardFor(null, sample());
    expect(shown.cards).toEqual(set.cards);
    expect(shown.tray.map(refKey)).toEqual(
      expect.arrayContaining(["concern:Topics/Bookbinding.md", "idea:vault:Inbox/2026-04-15 glaze colours.md"]),
    );
    expect(shown.tray.map(refKey)).not.toContain("concern:Topics/Old bookmarks.md");
    expect(boardFor(shown, sample())).toBe(shown);
  });

  test("no dashes of the long kinds in the sample or the engine", () => {
    const files = [
      "app/lib/v2/fixtures/sample-mind.ts",
      "app/lib/v2/mind/parse.ts",
      "app/lib/v2/mind/store.ts",
      "app/lib/v2/mind/arrange.ts",
      "app/lib/v2/mind/links.ts",
      "app/lib/v2/mind/undo.ts",
    ];
    for (const file of files) {
      const text = readFileSync(path.join(__dirname, "..", file), "utf8");
      expect(/[\u2013\u2014]/.test(text), file).toBe(false);
    }
  });
});
