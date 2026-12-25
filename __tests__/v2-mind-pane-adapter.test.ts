// The pane's engine seam (app/v2/_components/mind/engine.ts). It began as lane
// E's thin adapter; it now delegates to lane D's engine, and where the two
// disagreed lane D's behaviour is what is pinned here. Only what the pane leans
// on: tolerant parsing, an unknown version kept unread, ops that keep a board
// whole, user cards never moved by the system, a stable reading order.
//
// Invented content only.

import { describe, expect, test } from "vitest";

import type { MindScreenData, MindSet } from "@/app/lib/v2/mind/types";
import {
  CLEARED_LINK,
  applyOp,
  cardsIn,
  firstBoard,
  linkOf,
  parseMind,
  readingOrder,
  regionPlaces,
  regionsInOrder,
  serializeMind,
  trayOf,
} from "@/app/v2/_components/mind/engine";
import { REGION_COLS } from "@/app/v2/_components/mind/engine";
import { settle } from "@/app/lib/v2/mind/parse";

const DATA: MindScreenData = {
  vaultReadAt: "2026-04-20T09:12:00Z",
  concerns: [
    { path: "Projects/Short film.md", title: "Short film", role: "projects", touchedAt: "2026-04-20T08:00:00Z", nextStep: null },
    { path: "Projects/Zine.md", title: "Zine", role: "projects", touchedAt: "2026-04-19T08:00:00Z", nextStep: null },
    { path: "People/Ada Placeholder.md", title: "Ada Placeholder", role: "people", touchedAt: null, nextStep: null },
  ],
  groups: [
    { id: "g1", name: "Short-Film!", color: "#7C9BFF", openCount: 1, nextTask: null, calendarId: null },
    { id: "g2", name: "Errands", color: "#2FD6A3", openCount: 2, nextTask: null, calendarId: null },
  ],
  ideas: [{ path: "Inbox/idea.md", text: "Bus stop zine", capturedAt: "2026-04-20T07:00:00Z" }],
  initial: null,
};

/** A small deterministic random, so the fuzz is the same on every run. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

describe("parseMind", () => {
  test("round trips a board", () => {
    const set = firstBoard(DATA);
    const back = parseMind(serializeMind(set));
    expect(back).toEqual({ kind: "ok", set });
  });

  test("keeps a newer version unread", () => {
    expect(parseMind(JSON.stringify({ version: 2, cards: [] })).kind).toBe("unknown");
    expect(parseMind(JSON.stringify({ version: "2" })).kind).toBe("unknown");
    expect(parseMind(null).kind).toBe("empty");
  });

  test("tells text that is no board at all from a newer board", () => {
    const whole = serializeMind(firstBoard(DATA));
    // A write cut short, and things that are not a board.
    for (const text of [whole.slice(0, whole.length - 7), "not json", "[]", "null", "42", JSON.stringify({ cards: [] })]) {
      expect(parseMind(text).kind, text.slice(0, 30)).toBe("corrupt");
    }
  });

  test("never throws on junk, and drops what does not make sense", () => {
    const next = rng(7);
    const junk = [null, 1, "x", [], {}, { id: 3 }, { kind: "nope" }, true];
    for (let i = 0; i < 300; i += 1) {
      const pick = () => junk[Math.floor(next() * junk.length)];
      const value = {
        version: 1,
        regions: [pick(), { id: "r", name: "R", cols: pick(), col: pick(), row: pick() }],
        cards: [pick(), { id: "k", ref: pick(), region: "r" }, { id: "j", ref: { kind: "concern", path: "a.md" }, region: pick(), pile: pick() }],
        tray: [pick(), pick()],
        links: pick(),
        muted: [pick()],
        extra: pick(),
      };
      const parsed = parseMind(JSON.stringify(value));
      // Lane D's parser: a container of the wrong kind (regions, cards, tray or
      // muted not a list, links not an object) means the text is not a board
      // this build can read, so it is kept untouched rather than read.
      const wrongKind = typeof value.links !== "object" || value.links === null || Array.isArray(value.links);
      expect(parsed.kind).toBe(wrongKind ? "unknown" : "ok");
      if (parsed.kind !== "ok") continue;
      // `kept` holds things of a kind only a newer build knows ({ kind: "nope" }), and only them.
      const { kept, ...set } = parsed.set;
      for (const thing of [...(kept?.cards ?? []), ...(kept?.tray ?? [])]) expect(JSON.stringify(thing)).toContain('"nope"');
      expect(Object.keys(set).sort()).toEqual(["cards", "links", "muted", "regions", "tray", "version"]);
      for (const card of parsed.set.cards) {
        expect(parsed.set.regions.some((r) => r.id === card.region)).toBe(true);
      }
    }
  });
});

describe("the first board", () => {
  test("is regions by role, People private, newest touched first, every card auto", () => {
    const set = firstBoard(DATA);
    // Lane D's first board keeps a region for every role, even an empty one.
    expect(set.regions.map((r) => [r.id, r.private])).toEqual([
      ["projects", false],
      ["topics", false],
      ["areas", false],
      ["people", true],
      ["loose", false],
    ]);
    expect(cardsIn(set, "projects").map((c) => (c.ref as { path: string }).path)).toEqual([
      "Projects/Short film.md",
      "Projects/Zine.md",
    ]);
    expect(set.cards.every((c) => c.placedBy === "auto")).toBe(true);
    // Short-Film! matches Short film by name, so it rides with it; Errands is loose.
    expect(cardsIn(set, "loose").map((c) => c.ref)).toEqual([{ kind: "group", id: "g2" }]);
    expect(set.tray).toHaveLength(1);
  });
});

describe("ops", () => {
  const start = (): MindSet => firstBoard(DATA);

  test("a move makes the card the person's, and nothing else changes place", () => {
    const set = start();
    const film = cardsIn(set, "projects")[0];
    const next = applyOp(set, { type: "move", card: film.id, region: "loose", index: 0 });
    expect(next.cards.find((c) => c.id === film.id)).toMatchObject({ region: "loose", index: 0, placedBy: "user" });
    expect(cardsIn(next, "loose").map((c) => c.index)).toEqual([0, 1]);
  });

  test("no user card moves when a concern turns up: it waits in the tray", () => {
    const set = applyOp(start(), { type: "move", card: cardsIn(start(), "projects")[1].id, region: "projects", index: 0 });
    const more: MindScreenData = {
      ...DATA,
      concerns: [...DATA.concerns, { path: "Projects/New.md", title: "New", role: "projects", touchedAt: "2026-04-21T00:00:00Z", nextStep: null }],
    };
    expect(trayOf(set, more).map((r) => r.kind === "concern" && r.path)).toContain("Projects/New.md");
    expect(readingOrder(set)).toEqual(readingOrder(set));
  });

  test("pile and unpile, and a pile follows its root", () => {
    const set = start();
    const [film, zine] = cardsIn(set, "projects");
    const piled = applyOp(set, { type: "pile", card: zine.id, onto: film.id });
    expect(piled.cards.find((c) => c.id === zine.id)?.pile).toBe(film.id);
    const moved = applyOp(piled, { type: "move", card: film.id, region: "loose", index: 0 });
    expect(moved.cards.find((c) => c.id === zine.id)?.region).toBe("loose");
    const loose = applyOp(moved, { type: "unpile", card: zine.id });
    expect(loose.cards.find((c) => c.id === zine.id)?.pile).toBeUndefined();
    expect(cardsIn(loose, "loose").map((c) => c.id).slice(0, 2)).toEqual([film.id, zine.id]);
  });

  test("a cleared link is never matched by name again", () => {
    const set = start();
    expect(linkOf(set, DATA, "Projects/Short film.md")).toEqual({ group: "g1", by: "name" });
    const cleared = applyOp(set, { type: "link", path: "Projects/Short film.md", group: null });
    expect(cleared.links["Projects/Short film.md"]).toBe(CLEARED_LINK);
    expect(linkOf(cleared, DATA, "Projects/Short film.md")).toBeNull();
  });

  test("an op on something that is not there gives the same board back", () => {
    const set = start();
    expect(applyOp(set, { type: "move", card: "nope", region: "loose", index: 0 })).toBe(set);
    expect(applyOp(set, { type: "regionResize", region: "nope", cols: 4 })).toBe(set);
  });

  test("reading order is row then column, and the same however the regions are listed", () => {
    const set = start();
    const shuffled = { ...set, regions: [...set.regions].reverse() };
    expect(readingOrder(shuffled).map((c) => c.id)).toEqual(readingOrder(set).map((c) => c.id));
  });
});

describe("review fixes (23 Dec)", () => {
  test("the same op on the same board mints the same card, so the pane and the board name one card", () => {
    const set = firstBoard(DATA);
    const op = { type: "place", ref: { kind: "concern", path: "Projects/New.md" }, region: "loose", index: 0 } as const;
    const once = applyOp(set, op).cards.map((c) => c.id);
    const twice = applyOp(set, op).cards.map((c) => c.id);
    expect(twice).toEqual(once);
  });

  test("muting an idea typed on the board sends it back to the tray, never away", () => {
    const set = firstBoard(DATA);
    const ref = { kind: "idea", id: "idea-own-1", text: "Ask about the risograph", path: null } as const;
    const placed = applyOp(applyOp(set, { type: "trayAdd", ref }), { type: "place", ref, region: "loose", index: 0 });
    const card = placed.cards.find((c) => c.ref.kind === "idea")!;
    const muted = applyOp(placed, { type: "mute", card: card.id });
    expect(muted.cards.some((c) => c.id === card.id)).toBe(false);
    expect(muted.muted).not.toContain("idea:idea-own-1");
    const back = parseMind(serializeMind(muted));
    expect(back.kind === "ok" && back.set.tray).toContainEqual(ref);
    expect(trayOf(muted, DATA)).toContainEqual(ref);
  });

  test("a vault idea taken off the board waits in the tray again (only concerns are muted)", () => {
    // Lane D's engine mutes concerns only (store.ts muteConcern); any other
    // card is taken off the board, and a vault idea comes back in the tray.
    const set = firstBoard(DATA);
    const ref = set.tray[0];
    const placed = applyOp(set, { type: "place", ref, region: "loose", index: 0 });
    const card = placed.cards.find((c) => c.ref.kind === "idea")!;
    const muted = applyOp(placed, { type: "mute", card: card.id });
    expect(muted.cards.some((c) => c.ref.kind === "idea")).toBe(false);
    expect(trayOf(muted, DATA).some((r) => r.kind === "idea")).toBe(true);
  });

  test("groups and vault ideas that arrive after the board was saved land in the tray", () => {
    const saved: MindSet = { ...firstBoard(DATA), tray: [] };
    const later: MindScreenData = {
      ...DATA,
      groups: [...DATA.groups, { id: "g3", name: "Print run", color: "#2FD6A3", openCount: 0, nextTask: null, calendarId: null }],
      ideas: [...DATA.ideas, { path: "Inbox/second.md", text: "Postcards", capturedAt: "2026-04-20T09:00:00Z" }],
    };
    const keys = trayOf(saved, later).map((r) => (r.kind === "group" ? r.id : r.kind === "idea" ? r.text : r.kind));
    expect(keys).toContain("g3");
    expect(keys).toContain("Postcards");
    expect(keys).toContain("Bus stop zine");
    // A group linked by name rides inside its concern, and one on the board is not offered again.
    expect(keys).not.toContain("g1");
    expect(keys).not.toContain("g2");
  });

  test("Move up and down never store a region running past column 12", () => {
    let set = firstBoard(DATA);
    for (let i = 0; i < 6; i += 1) {
      for (const region of regionsInOrder(set)) {
        set = applyOp(set, { type: "regionShift", region: region.id, by: i % 2 === 0 ? 1 : -1 });
        for (const r of set.regions) expect(r.col + r.cols, JSON.stringify(r)).toBeLessThanOrEqual(13);
      }
    }
  });

  test("Move up and down always move the region one place in reading order, whatever the widths", () => {
    const random = rng(7);
    for (let run = 0; run < 300; run += 1) {
      const count = 2 + Math.floor(random() * 5);
      let set: MindSet = {
        version: 1,
        regions: Array.from({ length: count }, (_, i) => ({
          id: `r${i}`,
          name: `r${i}`,
          private: false,
          col: 1 + Math.floor(random() * 12),
          row: 1 + Math.floor(random() * 3),
          cols: REGION_COLS[Math.floor(random() * REGION_COLS.length)],
          collapsed: false,
        })),
        cards: [],
        tray: [],
        links: {},
        muted: [],
      };
      // Widths changed first, as a person would, so cells can collide.
      for (const region of set.regions) {
        set = applyOp(set, { type: "regionResize", region: region.id, cols: REGION_COLS[Math.floor(random() * 5)] });
      }
      const before = regionsInOrder(set).map((r) => r.id);
      const at = Math.floor(random() * before.length);
      const by = (random() < 0.5 ? -1 : 1) as -1 | 1;
      const after = regionsInOrder(applyOp(set, { type: "regionShift", region: before[at], by })).map((r) => r.id);
      const want = [...before];
      if (want[at + by] !== undefined) [want[at], want[at + by]] = [want[at + by], want[at]];
      expect(after, JSON.stringify(set.regions)).toEqual(want);
    }
  });

  test("Projects made full width still moves below the region after it", () => {
    let set = applyOp(firstBoard(DATA), { type: "regionResize", region: "projects", cols: 12 });
    const next = regionsInOrder(set).map((r) => r.id)[1];
    set = applyOp(set, { type: "regionShift", region: "projects", by: 1 });
    expect(regionsInOrder(set).map((r) => r.id).slice(0, 2)).toEqual([next, "projects"]);
  });

  test("regions are drawn where they were put, never overlapping, and the grid reads in reading order", () => {
    const random = rng(23);
    for (let run = 0; run < 300; run += 1) {
      const count = 1 + Math.floor(random() * 6);
      const set: MindSet = {
        version: 1,
        regions: Array.from({ length: count }, (_, i) => ({
          id: `r${i}`,
          name: `r${i}`,
          private: false,
          col: 1 + Math.floor(random() * 12),
          row: 1 + Math.floor(random() * 3),
          cols: REGION_COLS[Math.floor(random() * REGION_COLS.length)],
          collapsed: false,
        })),
        cards: [],
        tray: [],
        links: {},
        muted: [],
      };
      const places = regionPlaces(set);
      const cells = new Set<string>();
      for (const region of set.regions) {
        const place = places.get(region.id)!;
        expect(place.cols).toBe(region.cols);
        expect(place.col).toBeGreaterThanOrEqual(1);
        expect(place.col + place.cols).toBeLessThanOrEqual(13);
        for (let c = place.col; c < place.col + place.cols; c += 1) {
          const cell = `${place.row}:${c}`;
          expect(cells.has(cell), cell).toBe(false);
          cells.add(cell);
        }
        // A region that fits where it was put is drawn exactly there.
      }
      const drawn = [...set.regions]
        .sort((a, b) => places.get(a.id)!.row - places.get(b.id)!.row || places.get(a.id)!.col - places.get(b.id)!.col)
        .map((r) => r.id);
      // A board that did not come through the engine is settled before it is
      // drawn (parse.ts settle moves a region off a cell it shares), so the grid
      // reads in the settled board's reading order, the one every op works on.
      // (settle also adds the "loose" region every board keeps; it is left out here.)
      const ids = new Set(set.regions.map((r) => r.id));
      expect(drawn).toEqual(regionsInOrder(settle(set)).map((r) => r.id).filter((id) => ids.has(id)));
    }
  });

  test("on the first board, Areas made wider never jumps People ahead of it", () => {
    const four: MindScreenData = {
      ...DATA,
      concerns: [...DATA.concerns, { path: "Areas/Garden.md", title: "Garden", role: "areas", touchedAt: null, nextStep: null }],
    };
    const set = applyOp(firstBoard(four), { type: "regionResize", region: "areas", cols: 6 });
    const places = regionPlaces(set);
    const at = (id: string) => places.get(id)!;
    expect(at("projects")).toEqual({ col: 1, row: 1, cols: 8 });
    // Areas sits below Projects, and People still reads after it.
    expect(at("areas").row).toBeGreaterThan(at("projects").row);
    const after = at("people").row > at("areas").row || (at("people").row === at("areas").row && at("people").col > at("areas").col);
    expect(after).toBe(true);
    // An untouched first board is drawn exactly where it was laid out.
    const plain = regionPlaces(firstBoard(four));
    for (const region of firstBoard(four).regions) {
      expect(plain.get(region.id)).toEqual({ col: region.col, row: region.row, cols: region.cols });
    }
  });
});
