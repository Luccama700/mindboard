// @vitest-environment jsdom
//
// Nothing gets lost: every link from the desk to the old app lands on a page
// that exists, every pane the "Where did it go?" list names is a real one, every
// pane has its way to the old page, and the old app's routines and approvals
// show on the desk without anything there that saves.

import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";

import { cleanup, render, within } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, describe, expect, test, vi } from "vitest";

import { sampleDesk } from "@/app/lib/v2/fixtures/sample-desk";
import { sampleRoutines } from "@/app/lib/v2/fixtures/sample-routines";
import { OLD_APP_NOTES, loadOldAppParts } from "@/app/lib/v2/live/old-app";
import { EMPTY_TILE_SET, PANES, arrangementOf, openPanes } from "@/app/lib/v2/tiles";
import { ELSEWHERE, OLD_FEATURES, OLD_PAGE, PANE_LINKS } from "@/app/lib/v2/view/old-pages";
import { buildRoutines, scheduleLabel, type RoutineRule } from "@/app/lib/v2/view/routines";
import { steadyZone } from "@/app/lib/v2/view/zone";
import { RoutinesList } from "@/app/v2/_components/routines-list";
import { AppearanceRoot } from "@/app/v2/_components/appearance-root";
import { DeskClient } from "@/app/v2/_desk/desk-client";
import { headsUpParts, type HeadsUpInput } from "@/app/v2/_desk/heads-up";

const ROOT = path.resolve(__dirname, "..");

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

/**
 * Every page of the app outside /v2, by its address: "/tasks/history" to its
 * folder. A folder in brackets (a route group) is not part of the address.
 */
function oldPages(): Map<string, string> {
  const pages = new Map<string, string>();
  const walk = (dir: string, at: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        if (/^[_.@]/.test(entry.name) || ["v2", "api"].includes(entry.name)) continue;
        walk(path.join(dir, entry.name), entry.name.startsWith("(") ? at : `${at}/${entry.name}`);
      } else if (entry.name === "page.tsx") {
        pages.set(at === "" ? "/" : at, dir);
      }
    }
  };
  walk(path.join(ROOT, "app"), "");
  return pages;
}

const PAGES = oldPages();

/** Why an address goes nowhere, or null when it lands. */
function broken(href: string): string | null {
  const url = new URL(href, "http://desk.test");
  if (url.origin !== "http://desk.test") return "leaves the app";
  if (url.search !== "") return "carries a search nobody checks";
  const dir = PAGES.get(url.pathname);
  if (dir === undefined) return "no such page";
  if (url.hash === "") return null;
  const source = readFileSync(path.join(dir, "page.tsx"), "utf8");
  return source.includes(`id="${url.hash.slice(1)}"`) ? null : "no such place on the page";
}

describe("every link target exists", () => {
  test("the checker itself says no", () => {
    expect(broken("/tasks")).toBeNull();
    expect(broken("/nowhere")).toBe("no such page");
    expect(broken("/settings#nowhere")).toBe("no such place on the page");
    expect(broken("https://example.com/tasks")).toBe("leaves the app");
  });

  const all = [
    ...Object.values(OLD_PAGE),
    ...ELSEWHERE,
    ...OLD_FEATURES.map((feature) => feature.link),
    ...Object.values(PANE_LINKS).flat(),
  ];
  test.each([...new Set(all.map((link) => link.href))])("%s", (href) => {
    expect(broken(href)).toBeNull();
  });

  test("every link the desk draws to the old app, on the phone and on a big screen", () => {
    const { container } = render(
      createElement(DeskClient, { data: { ...sampleDesk(null), approvals: 2 }, initial: EMPTY_TILE_SET, date: null }),
    );
    const hrefs = [...container.querySelectorAll("a[href]")]
      .map((link) => link.getAttribute("href") as string)
      .filter((href) => !/^(\/v2\/|[?#])/.test(href));
    expect(hrefs.length).toBeGreaterThan(20);
    expect([...new Set(hrefs)].filter((href) => broken(href) !== null)).toEqual([]);
  });

  test("an old page that is not linked from the desk is named here, with why", () => {
    const linked = new Set(all.map((link) => new URL(link.href, "http://desk.test").pathname));
    // A page in a route group is a new front page, not one of the old app's.
    const old = [...PAGES].filter(([, dir]) => !/[\\/]\(/.test(dir)).map(([page]) => page);
    const left = old.filter((page) => !linked.has(page)).sort();
    expect(left).toEqual([
      "/brain/note/[...path]", // from Brain
      "/learn/[id]/chat", // from Learn
      "/learn/[id]/study", // from Learn
      "/login", // the desk sends a signed out visitor there itself
      "/mindspace/import", // from Mindspace
      "/people/[id]", // from People
      "/share/taiga/[token]", // for visitors with a link; made in Settings
    ]);
  });
});

describe("where did it go", () => {
  test("names real panes, once per feature, in plain words", () => {
    const panes = new Set(PANES.map((pane) => pane.id));
    expect(new Set(OLD_FEATURES.map((feature) => feature.id)).size).toBe(OLD_FEATURES.length);
    for (const feature of OLD_FEATURES) {
      for (const pane of feature.panes) expect(panes.has(pane), `${feature.id}: ${pane}`).toBe(true);
      expect(`${feature.was} ${feature.now}`).not.toMatch(/[\u2013\u2014]/);
    }
  });

  test("every pane but the Mind has the old page that changes it under it", () => {
    expect(Object.keys(PANE_LINKS).sort()).toEqual(PANES.map((pane) => pane.id).sort());
    const { container } = render(
      createElement(DeskClient, { data: sampleDesk(null), initial: EMPTY_TILE_SET, date: null }),
    );
    for (const { id } of PANES) {
      const drawn = [...container.querySelectorAll(`.v2-frame[data-pane="${id}"] .v2-pane-links a`)];
      expect(drawn.map((link) => link.getAttribute("href")), id).toEqual(PANE_LINKS[id].map((link) => link.href));
      if (id !== "mind") expect(drawn.length, id).toBeGreaterThan(0);
    }
  });

  test("what has no pane of its own is under Elsewhere, or in Settings", () => {
    const listed = new Set<string>(ELSEWHERE.map((link) => link.href));
    for (const feature of OLD_FEATURES) {
      if (feature.panes.length > 0) continue;
      const [page] = feature.link.href.split("#");
      expect(listed.has(page), feature.id).toBe(true);
    }
  });

  // One tap from the ? or from a pane, never only inside the folded list.
  test("no old page is only in the folded list", () => {
    const shown = new Set([...ELSEWHERE, ...Object.values(PANE_LINKS).flat()].map((link) => link.href.split("#")[0]));
    const folded = Object.values(OLD_PAGE).filter((link) => !shown.has(link.href.split("#")[0]));
    expect(folded).toEqual([]);
  });

  // The drawn tests above draw every frame, so they cannot tell an open pane
  // from one nobody can see.
  test("the day (with its routines) and what is past its date are open in Today on every screen", () => {
    for (const screen of ["compact", "regular", "wide"] as const) {
      const open = openPanes(arrangementOf(EMPTY_TILE_SET, "today", screen).tree);
      expect(open, screen).toEqual(expect.arrayContaining(["today", "past-due"]));
    }
  });

  test("the phone's ? lists all of it, each with its link", () => {
    const { container } = render(
      createElement(DeskClient, { data: sampleDesk(null), initial: EMPTY_TILE_SET, date: null }),
    );
    const where = container.querySelector(".v2-guide-compact .v2-where") as HTMLElement;
    const rows = [...where.querySelectorAll("dl > div")];
    expect(rows.map((row) => row.querySelector("dt")?.textContent)).toEqual(OLD_FEATURES.map((feature) => feature.was));
    expect(rows.map((row) => row.querySelector("a")?.getAttribute("href"))).toEqual(
      OLD_FEATURES.map((feature) => feature.link.href),
    );
  });
});

// ---------------------------------------------------------------- routines

const RULE: RoutineRule = {
  id: "r",
  title: "Oil the hinges",
  frequency: "daily",
  weekdays: null,
  day_of_month: null,
  interval_days: null,
  start_date: null,
  due_time: null,
  duration_min: null,
  tag: null,
};

describe("routines", () => {
  // 2026-04-15 is a Wednesday.
  const DATE = "2026-04-15";
  const build = (rules: RoutineRule[], over: Partial<Parameters<typeof buildRoutines>[0]> = {}) =>
    buildRoutines({ date: DATE, rules, done: [], slots: [], ...over });

  test("what lands today is by time, then the untimed; the rest is by when it comes round", () => {
    const data = build([
      { ...RULE, id: "none" },
      { ...RULE, id: "late", due_time: "20:00:00" },
      { ...RULE, id: "early", due_time: "07:30:00" },
      { ...RULE, id: "first", frequency: "monthly", day_of_month: 1 },
      { ...RULE, id: "friday", frequency: "weekly", weekdays: [5] },
    ]);
    expect(data.today.map((row) => [row.id, row.time])).toEqual([["early", "07:30"], ["late", "20:00"], ["none", null]]);
    expect(data.later.map((row) => [row.id, row.next])).toEqual([["friday", "2026-04-17"], ["first", "2026-05-01"]]);
  });

  test("the day's agreed time wins, and a tick counts only on a day it lands", () => {
    const data = build(
      [
        { ...RULE, id: "a", due_time: "17:00:00", duration_min: 45 },
        { ...RULE, id: "b", frequency: "weekly", weekdays: [5] },
      ],
      {
        done: ["a", "b"].map((rule_id) => ({ rule_id, occurred_on: DATE })),
        slots: [{ rule_id: "a", occurred_on: DATE, start_time: "18:15:00", duration_min: null, gcal_event_id: "ev" }],
      },
    );
    expect(data.today[0]).toMatchObject({ time: "18:15", minutes: 45, done: true, onCalendar: true });
    expect(data.later[0].done).toBe(false);
  });

  describe.each([
    ["summer", "2026-07-15"],
    ["winter", "2028-01-12"],
  ])("of a Vancouver account on a desk in Sao Paulo, in %s", (_season, day) => {
    // Both days are Wednesdays, and four hours apart on the two clocks.
    const next = day.replace(/\d\d$/, (on) => String(Number(on) + 1));
    const clocks = { here: "America/Sao_Paulo", account: steadyZone("America/Vancouver") };
    const evening: RoutineRule = { ...RULE, id: "swim", frequency: "weekly", weekdays: [3], due_time: "21:30:00" };
    const at = (date: string, over: Partial<Parameters<typeof buildRoutines>[0]> = {}) =>
      build([evening], { date, clocks, ...over });

    test("a time is the same moment here, and may be the next day here", () => {
      const morning = { ...RULE, id: "a", due_time: "07:00:00" };
      expect(build([morning], { date: day, clocks }).today.map((row) => row.time)).toEqual(["11:00"]);
      expect(at(day)).toMatchObject({ today: [], later: [{ time: "01:30", next }] });
      expect(at(next)).toMatchObject({ today: [{ time: "01:30", next: null }], later: [] });
    });

    test("its tick and its agreed time are those of the day it belongs to", () => {
      expect(at(next, { done: [{ rule_id: "swim", occurred_on: day }] }).today[0].done).toBe(true);
      expect(at(next, { done: [{ rule_id: "swim", occurred_on: next }] }).today[0].done).toBe(false);
      const slots = [{ rule_id: "swim", occurred_on: day, start_time: "15:00", duration_min: 45, gcal_event_id: "ev" }];
      expect(at(day, { slots }).today).toMatchObject([{ time: "19:00", minutes: 45, onCalendar: true }]);
      expect(at(next, { slots }).today).toEqual([]);
    });

    test("one with no time stays on its day", () => {
      const data = build([{ ...evening, due_time: null }], { date: day, clocks, done: [{ rule_id: "swim", occurred_on: day }] });
      expect(data.today).toMatchObject([{ time: null, done: true }]);
    });
  });

  test.each([
    [{ ...RULE }, "Every day"],
    [{ ...RULE, frequency: "weekly", weekdays: [0, 1, 2, 3, 4, 5, 6] }, "Every day"],
    [{ ...RULE, frequency: "weekly", weekdays: [5, 1, 3] }, "Mon, Wed and Fri"],
    [{ ...RULE, frequency: "weekly", weekdays: [0] }, "Sun"],
    [{ ...RULE, frequency: "monthly", day_of_month: 5 }, "Day 5 of the month"],
    [{ ...RULE, frequency: "custom", interval_days: 3, start_date: "2026-04-01" }, "Every 3 days"],
    [{ ...RULE, frequency: "custom", interval_days: 1, start_date: "2026-04-01" }, "Every day"],
  ] as [RoutineRule, string][])("the schedule reads as words (%#)", (rule, words) => {
    expect(scheduleLabel(rule)).toBe(words);
  });

  test("the list says when, how long and what is ticked, and offers nothing that saves", () => {
    const { container } = render(
      createElement(AppearanceRoot, null, createElement(RoutinesList, { routines: sampleRoutines() })),
    );
    const section = container.querySelector(".v2-routines") as HTMLElement;
    expect(within(section).getByText("Water the plants").closest("[data-done]")).not.toBeNull();
    expect(section.textContent).toContain("18:15, 45 minutes");
    expect(within(section).getAllByRole("button").map((button) => button.textContent)).toEqual(["2 on other days"]);
  });

  test("a title's own words in brackets stay on the row, beside the schedule", () => {
    const data = build([{ ...RULE, title: "Stretch (hips first, then back)" }]);
    const { container } = render(
      createElement(AppearanceRoot, null, createElement(RoutinesList, { routines: data })),
    );
    expect(container.querySelector(".v2-row-title")?.textContent).toBe("Stretch");
    expect(container.querySelector(".v2-detail")?.textContent).toBe("Every day. hips first, then back");
  });

  test("they are on the desk itself, in the day pane, and gone when there is nothing to say", () => {
    const draw = (routines: ReturnType<typeof sampleRoutines> | null) =>
      render(createElement(DeskClient, { data: { ...sampleDesk(null), routines }, initial: EMPTY_TILE_SET, date: null }))
        .container;
    const desk = draw(sampleRoutines());
    expect(desk.querySelector('[data-pane="today"] .v2-routines')).not.toBeNull();
    // Where one is ticked off: the old stream, linked under the same pane.
    expect(desk.querySelector('.v2-frame[data-pane="today"] .v2-pane-links a')?.getAttribute("href")).toBe("/");
    cleanup();
    expect(draw(null).querySelector(".v2-routines")).toBeNull();
  });
});

// --------------------------------------------------------------- approvals

describe("approvals", () => {
  const input: HeadsUpInput = {
    clock: "10:20",
    stops: [],
    asks: 0,
    feeds: [],
    feedLabels: {},
    vault: null,
    timeZone: "America/Phoenix",
  };
  const part = (approvals: number | null | undefined) =>
    headsUpParts({ ...input, approvals }).find((held) => held.key === "approvals");

  test("the line counts them and leads to the page that keeps the tap", () => {
    expect(part(1)).toMatchObject({ text: "1 to approve.", href: "/approvals" });
    expect(part(3)?.text).toBe("3 to approve.");
    for (const none of [0, null, undefined]) expect(part(none)).toBeUndefined();
  });

  test("on the desk it is a link, never a button that approves", () => {
    const { container } = render(
      createElement(DeskClient, { data: { ...sampleDesk(null), approvals: 2 }, initial: EMPTY_TILE_SET, date: null }),
    );
    // In the line, and on the phone's own card above it.
    for (const at of [".v2-headsup-line", ".v2-next-rest"]) {
      const held = container.querySelector(`.v2-guide-compact ${at} [data-part="approvals"]`) as HTMLElement;
      const link = held.matches("a") ? held : held.querySelector("a");
      expect(link?.getAttribute("href"), at).toBe("/approvals");
      expect(held.matches("button") || held.querySelector("button") !== null, at).toBe(false);
    }
  });
});

// -------------------------------------------------------------- the live read

type Call = [method: string, ...args: unknown[]];
type Answer = { data?: unknown; count?: number | null; error?: unknown };

/** A client that records every call and answers per table. Anything that writes throws. */
function fakeClient(answers: Record<string, Answer>) {
  const calls = new Map<string, Call[]>();
  const client = {
    from(table: string) {
      const log: Call[] = [];
      calls.set(table, log);
      const chain: Record<string, unknown> = {
        then: (ok: (value: unknown) => unknown, no: (error: unknown) => unknown) =>
          Promise.resolve({ data: null, count: null, error: null, ...answers[table] }).then(ok, no),
      };
      for (const method of ["select", "eq", "gte", "lte", "order"]) {
        chain[method] = (...args: unknown[]) => {
          log.push([method, ...args]);
          return chain;
        };
      }
      return chain;
    },
  };
  return { client: client as unknown as Parameters<typeof loadOldAppParts>[0], calls };
}

describe("the live read", () => {
  const ANSWERS: Record<string, Answer> = {
    recurring_tasks: {
      data: [
        { ...RULE, id: "a", tag: undefined, groups: { name: "House", color: "#7755aa" } },
        { ...RULE, id: "b", tag: undefined, groups: null },
      ],
    },
    recurring_task_completions: { data: [{ rule_id: "b", occurred_on: "2026-04-15" }] },
    recurring_task_slots: { data: [] },
    ai_audit_log: { count: 2 },
  };

  test("reads four tables, each only for the account it was asked about", async () => {
    const { client, calls } = fakeClient(ANSWERS);
    const parts = await loadOldAppParts(client, "user-a", "2026-04-15");
    expect(parts.approvals).toBe(2);
    expect(parts.notes).toEqual([]);
    expect(parts.routines?.today.map((row) => [row.id, row.done, row.tag])).toEqual([
      ["a", false, { label: "House", color: "#7755aa" }],
      ["b", true, null],
    ]);
    expect([...calls.keys()].sort()).toEqual([
      "ai_audit_log",
      "recurring_task_completions",
      "recurring_task_slots",
      "recurring_tasks",
    ]);
    for (const [table, log] of calls) expect(log, table).toContainEqual(["eq", "user_id", "user-a"]);
    expect(calls.get("ai_audit_log")).toContainEqual(["eq", "status", "proposed"]);
  });

  test.each(["recurring_tasks", "recurring_task_completions", "recurring_task_slots"])(
    "%s failing costs the routines, not the approvals, and says so without the database's words",
    async (table) => {
      const { client } = fakeClient({ ...ANSWERS, [table]: { error: { message: "secret detail" } } });
      const parts = await loadOldAppParts(client, "user-a", "2026-04-15");
      expect(parts).toEqual({ routines: null, approvals: 2, notes: [OLD_APP_NOTES.routines] });
    },
  );

  test("approvals failing says so and is never read as none waiting", async () => {
    const { client } = fakeClient({ ...ANSWERS, ai_audit_log: { error: { message: "x" } } });
    const parts = await loadOldAppParts(client, "user-a", "2026-04-15");
    expect(parts.approvals).toBeNull();
    expect(parts.routines).not.toBeNull();
    expect(parts.notes).toEqual([OLD_APP_NOTES.approvals]);
  });

  test("every column it names is in the migrations", async () => {
    const { client, calls } = fakeClient(ANSWERS);
    await loadOldAppParts(client, "user-a", "2026-04-15");
    const dir = path.join(ROOT, "supabase", "migrations");
    expect(existsSync(dir)).toBe(true);
    const sql = readdirSync(dir)
      .filter((file) => file.endsWith(".sql"))
      .map((file) => readFileSync(path.join(dir, file), "utf8"))
      .join("\n");
    for (const [table, log] of calls) {
      const about = [...sql.matchAll(new RegExp(`(?:create|alter) table (?:if (?:not )?exists )?(?:public\\.)?${table}\\b[^;]*;`, "gi"))]
        .map((match) => match[0])
        .join("\n");
      const named = log.flatMap(([method, first]) =>
        method === "select"
          ? String(first).replace(/groups\([^)]*\)/, "group_id").split(",").map((column) => column.trim())
          : [String(first)],
      );
      for (const column of named) expect(about, `${table}.${column}`).toMatch(new RegExp(`\\b${column}\\b`));
    }
  });
});
