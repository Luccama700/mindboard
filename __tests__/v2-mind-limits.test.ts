// Lane D: link ops on the board, a muted concern's group, and the length caps.
// A board never places a thing that the next load would drop.

import { describe, expect, test } from "vitest";

import { firstBoard, reconcile } from "@/app/lib/v2/mind/arrange";
import { concernOf, groupOf, linkOf, linkedGroups } from "@/app/lib/v2/mind/links";
import { MAX_PATH, MAX_TEXT, parseMindSet, refKey, serializeMindSet } from "@/app/lib/v2/mind/parse";
import {
  addIdea,
  clearConcernLink,
  confirmConcernLink,
  linkConcern,
  muteConcern,
  unmuteConcern,
} from "@/app/lib/v2/mind/store";
import { EMPTY_UNDO, popUndo, record } from "@/app/lib/v2/mind/undo";
import type { MindScreenData, MindSet } from "@/app/lib/v2/mind/types";

import { deepFreeze, smallBoard } from "./v2-mind-helpers";

const board = () => deepFreeze(smallBoard());
const reload = (set: MindSet) => parseMindSet(JSON.parse(serializeMindSet(set)));

function data(extra: Partial<MindScreenData> = {}): MindScreenData {
  return {
    vaultReadAt: "2026-04-15T09:00:00-07:00",
    concerns: [],
    groups: [],
    ideas: [],
    initial: null,
    ...extra,
  };
}

describe("link ops", () => {
  test("link, confirm and clear are board ops with a link event", () => {
    const linked = linkConcern(board(), "P/B.md", "g1");
    expect(linked.event).toEqual({ kind: "link", card: "concern:P/B.md" });
    expect(linkOf(linked.set, "P/B.md")).toEqual({ state: "confirmed", group: "g1" });
    expect(linkConcern(deepFreeze(linked.set), "P/B.md", "g1").refused).toBe("same");

    const cleared = clearConcernLink(deepFreeze(linked.set), "P/B.md");
    expect(cleared.event?.kind).toBe("link");
    expect(groupOf(cleared.set, "P/B.md")).toBeNull();
    expect(confirmConcernLink(deepFreeze(cleared.set), "P/B.md").refused).toBe("same");
  });

  test("a suggestion is confirmed in one step, and undo takes it back", () => {
    const start = deepFreeze({ ...smallBoard(), links: { "P/A.md": "?g2" } });
    const change = confirmConcernLink(start, "P/A.md");
    expect(linkOf(change.set, "P/A.md")).toEqual({ state: "confirmed", group: "g2" });
    const step = record(EMPTY_UNDO, start, change, "Confirm link");
    expect(popUndo(step.ring)?.entry.set).toBe(start);
  });

  test("a group id a link cannot hold is refused", () => {
    expect(linkConcern(board(), "P/B.md", "?g").refused).toBe("same");
    expect(linkConcern(board(), "P/B.md", "g".repeat(513)).refused).toBe("same");
  });
});

describe("a muted concern's group", () => {
  const groups = [{ id: "g-film", name: "Film", color: "#fff", openCount: 1, nextTask: null, calendarId: null }];

  test("shows on its own while muted, is never given to another concern, and goes back on unmute", () => {
    let set: MindSet = deepFreeze({ ...smallBoard(), links: { "P/A.md": "g-film" } });
    set = deepFreeze(muteConcern(set, "P/A.md").set);
    expect(linkedGroups(set).has("g-film")).toBe(false);

    // The source now has another concern with the group's name, and the group.
    const source = data({
      concerns: [{ path: "P/Film.md", title: "Film", role: "projects", touchedAt: null, nextStep: null }],
      groups,
    });
    set = deepFreeze(reconcile(set, source));
    expect(set.tray.map(refKey)).toContain("group:g-film");
    expect(linkOf(set, "P/Film.md")).toEqual({ state: "none" });

    set = deepFreeze(unmuteConcern(set, "P/A.md").set);
    const showing = Object.keys(set.links).filter((path) => groupOf(set, path) === "g-film");
    expect(showing).toEqual(["P/A.md"]);
    expect(concernOf(set, "g-film")).toBe("P/A.md");
    expect(linkedGroups(set).has("g-film")).toBe(true);
  });
});

describe("length caps", () => {
  const atCap = `P/${"a".repeat(MAX_PATH - 5)}.md`;
  const overCap = `P/${"b".repeat(MAX_PATH)}.md`;
  const ideaAtCap = `Ideas/${"i".repeat(MAX_PATH - 8 - 9)}.md`;
  const ideaOver = `Ideas/${"j".repeat(MAX_PATH)}.md`;
  const source = data({
    concerns: [
      { path: atCap, title: "long", role: "projects", touchedAt: null, nextStep: null },
      { path: overCap, title: "too long", role: "projects", touchedAt: null, nextStep: null },
    ],
    ideas: [
      { path: ideaAtCap, text: "w".repeat(MAX_TEXT + 50), capturedAt: "2026-04-15T09:00:00-07:00" },
      { path: ideaOver, text: "short", capturedAt: "2026-04-15T09:00:00-07:00" },
    ],
  });

  test("a first board places what fits, leaves off what would not survive, and reloads exactly", () => {
    expect(atCap.length).toBe(MAX_PATH);
    expect(ideaAtCap.length).toBe(MAX_PATH - 8);
    const set = firstBoard(source);
    const keys = [...set.cards.map((card) => refKey(card.ref)), ...set.tray.map(refKey)];
    expect(keys).toContain(`concern:${atCap}`);
    expect(keys.some((key) => key.includes(overCap))).toBe(false);
    expect(keys.some((key) => key.includes(ideaOver))).toBe(false);
    const idea = set.tray.find((ref) => ref.kind === "idea");
    expect(idea?.kind === "idea" && idea.text.length).toBe(MAX_TEXT);
    expect(serializeMindSet(reload(set)!)).toBe(serializeMindSet(set));
  });

  test("reconcile holds to the same caps", () => {
    const set = reconcile(board(), source);
    const keys = set.tray.map(refKey);
    expect(keys).toContain(`concern:${atCap}`);
    expect(keys.some((key) => key.includes(overCap) || key.includes(ideaOver))).toBe(false);
    expect(serializeMindSet(reload(set)!)).toBe(serializeMindSet(set));
  });

  test("a typed idea keeps at most what a board keeps, and survives a reload", () => {
    const change = addIdea(board(), "i-long", "x".repeat(MAX_TEXT + 10));
    const idea = change.set.tray.at(-1);
    expect(idea?.kind === "idea" && idea.text.length).toBe(MAX_TEXT);
    expect(serializeMindSet(reload(change.set)!)).toBe(serializeMindSet(change.set));
    expect(addIdea(board(), "i".repeat(513), "words").refused).toBe("empty");
  });
});
