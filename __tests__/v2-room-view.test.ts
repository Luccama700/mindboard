// Room view over the whole desk: one word for anything private in every pane,
// the heads-up line and the live region; no amounts of money; and a first frame
// from the server that is already room view and names nothing it cannot vouch
// for. The sample's invented content only.

import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { createElement } from "react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { sampleDesk } from "@/app/lib/v2/fixtures/sample-desk";
import { sampleMind } from "@/app/lib/v2/fixtures/sample-mind";
import type { MindScreenData, MindSet } from "@/app/lib/v2/mind/types";
import { EMPTY_TILE_SET, setCurrent } from "@/app/lib/v2/tiles";
import type { DeskScreenData } from "@/app/lib/v2/view/desk-data";
import { DESK_COPY } from "@/app/lib/v2/view/desk";
import { ROOM_COOKIE, ROOM_PRIVATE, roomCookie, roomStart, type RoomStart } from "@/app/lib/v2/view/room";
import { MIND_COPY } from "@/app/v2/_components/mind/copy";
import { ROOM_STORAGE_KEY } from "@/app/v2/_components/mind/context";
import { MIND_SAMPLE_STORAGE_KEY } from "@/app/v2/_components/mind/use-mind-board";
import { DeskClient } from "@/app/v2/_desk/desk-client";

const FIELD = "concern:Topics/Field notes.md";
const POTTERY = "concern:Projects/Pottery class.md";
const LAYOUTS = ["mind", "today", "week", "quests", "money"];

function stubMedia(width: number) {
  const matchMedia = (query: string) => ({
    media: query,
    matches: width >= Number(/min-width:\s*(\d+)px/.exec(query)?.[1] ?? Number.NaN),
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => true,
  });
  Object.defineProperty(window, "matchMedia", { value: matchMedia, configurable: true, writable: true });
}

function dropCookie() {
  document.cookie = `${ROOM_COOKIE}=; Path=/v2; Max-Age=0`;
  document.cookie = `${ROOM_COOKIE}=; Path=/; Max-Age=0`;
}

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  dropCookie();
  stubMedia(2000);
});
afterEach(() => {
  cleanup();
  window.localStorage.clear();
  vi.restoreAllMocks();
});

/** The sample with these concerns moved into the private People region. */
function keeping(...cards: string[]): DeskScreenData {
  const mind = sampleMind();
  const set = mind.initial as MindSet;
  for (const id of cards) expect(set.cards.some((card) => card.id === id), id).toBe(true);
  const initial = { ...set, cards: set.cards.map((card, at) => (cards.includes(card.id) ? { ...card, region: "people", index: 20 + at } : card)) };
  return { ...sampleDesk(null), mind: { ...mind, initial } };
}

/** Everything the desk calls by a private name: campus events, and the two groups' tasks. */
function privateNames(data: DeskScreenData): string[] {
  const events = [...(data.today.calendar?.events ?? []), ...data.today.input.fixed]
    .filter((event) => event.calendarId === "campus-sample")
    .map((event) => event.title);
  return [...new Set([...events, "Field notes writeup", "Glaze the test tiles"])];
}

const draw = (data: DeskScreenData, layout = "mind", room?: RoomStart) =>
  render(createElement(DeskClient, { data, initial: setCurrent(EMPTY_TILE_SET, layout), date: null, room })).container;

const lineOf = (root: HTMLElement) => root.querySelector(".v2-guide-compact .v2-headsup-line")?.textContent ?? "";

describe("one word for anything private, everywhere", () => {
  test.each(LAYOUTS)("the %s layout names no private event or task, the live region and tooltips included", (layout) => {
    const data = keeping(POTTERY, FIELD);
    const names = privateNames(data);
    const open = draw(data, layout).innerHTML;
    expect(names.some((name) => open.includes(name))).toBe(true);
    cleanup();

    window.localStorage.setItem(ROOM_STORAGE_KEY, "1");
    const html = draw(data, layout).innerHTML;
    for (const name of names) expect(html.includes(name), name).toBe(false);
    expect(html).toContain(ROOM_PRIVATE);
    expect(html.toLowerCase()).not.toContain(">busy<");
  });

  test("the heads-up line and the calendar agree: a public title in both, or the word in both", () => {
    window.localStorage.setItem(ROOM_STORAGE_KEY, "1");
    const data = keeping();
    const calls = data.today.input.fixed.filter((event) => !event.allDay);
    const shown = draw(data);
    const next = /Next: (.+?) at \d\d:\d\d/.exec(lineOf(shown))?.[1] ?? "";
    expect(next).not.toBe("");
    expect(next).not.toBe(ROOM_PRIVATE);
    expect(shown.querySelector(".v2-cal")?.textContent).toContain(next);
    cleanup();

    // Now that very thing, whatever it is, on a private calendar or a private group.
    const event = calls.find((entry) => entry.title.startsWith(next));
    const mind = data.mind as MindScreenData;
    const groups = mind.groups.map((group) =>
      group.id === "g-pottery" ? { ...group, calendarId: event?.calendarId ?? group.calendarId } : group,
    );
    const hidden = keeping(POTTERY, FIELD);
    const again = draw({ ...hidden, mind: { ...(hidden.mind as MindScreenData), groups } });
    expect(lineOf(again)).toContain(`Next: ${ROOM_PRIVATE} at `);
    expect(again.querySelector(".v2-cal")?.textContent).not.toContain(next);
  });

  test("a private group's every task is private, by the tag it carries", () => {
    // As on a real account: groups with several tasks, tags with the group's
    // name as it was typed (a stray space and all), and only the next task's id.
    const base = keeping(FIELD);
    const mine = { label: "Fieldwork ", color: "#7C9BFF" };
    const groups = (base.mind as MindScreenData).groups.map((group) =>
      group.id === "g-fieldwork" ? { ...group, name: "Fieldwork", nextTaskId: "t-another", nextTask: "Another" } : group,
    );
    const tags = { "t-essay": mine, "t-studio": mine, "t-ledger": mine, "t-letters": { label: "Post", color: "#2FD6A3" } };
    const done = [
      { id: "d-1", title: "Return the borrowed lens", lane: null, tag: mine, doneAt: "2026-04-14T17:00:00-07:00" },
      ...(base.quests?.done ?? []),
    ];
    const data: DeskScreenData = {
      ...base,
      mind: { ...(base.mind as MindScreenData), groups },
      today: { ...base.today, tags },
      quests: base.quests === null ? null : { ...base.quests, tags, done },
    };
    const secret = ["Field notes writeup", "Studio deposit", "Reconcile last week", "Return the borrowed lens", "Fieldwork"];
    for (const layout of LAYOUTS) {
      window.localStorage.setItem(ROOM_STORAGE_KEY, "0");
      const open = draw(data, layout).innerHTML;
      if (layout === "today") for (const name of secret.slice(0, 3)) expect(open, name).toContain(name);
      if (layout === "quests") expect(open).toContain("Return the borrowed lens");
      cleanup();
      window.localStorage.setItem(ROOM_STORAGE_KEY, "1");
      const html = draw(data, layout).innerHTML;
      for (const name of secret) expect(html.includes(name), `${layout}: ${name}`).toBe(false);
      if (layout === "today") expect(html).toContain("Reply to the two open letters");
      cleanup();
    }
  });

  test("a private group's task with a time of its own is private too, and so is its copy on an open calendar", () => {
    // On a real account such a task is no candidate, so it carries no tag, and
    // only one task of a group is the group's next. Its group is told by id.
    const base = keeping(FIELD);
    const { calendar } = base.today;
    const event = calendar?.events.find((entry) => !entry.allDay && entry.calendarId !== "campus-sample");
    if (calendar === null || event === undefined) throw new Error("the sample has an open event");
    const timed = {
      id: "task:t-quiet", title: "Quiet appointment", start: "2026-04-15T17:00:00-07:00", end: "2026-04-15T17:50:00-07:00",
      allDay: false, calendarId: null, location: null, countsTowardCap: false, source: "task" as const,
    };
    const data: DeskScreenData = {
      ...base,
      today: {
        ...base.today,
        input: { ...base.today.input, fixed: [...base.today.input.fixed, timed] },
        calendar: { ...calendar, events: [...calendar.events, { ...event, id: "open:pushed", title: "Quiet follow up" }] },
        groupIds: { "t-quiet": "g-fieldwork", "open:pushed": "g-fieldwork" },
      },
    };
    for (const layout of ["today", "mind", "week"]) {
      window.localStorage.setItem(ROOM_STORAGE_KEY, "0");
      const open = draw(data, layout).innerHTML;
      if (layout === "today") expect(open).toContain("Quiet appointment");
      if (layout === "week") expect(open).toContain("Quiet follow up");
      cleanup();
      window.localStorage.setItem(ROOM_STORAGE_KEY, "1");
      const html = draw(data, layout).innerHTML;
      expect(html.includes("Quiet"), layout).toBe(false);
      cleanup();
    }
  });

  test("a saved board this build cannot read makes everything private: nobody can say what it hides", () => {
    window.localStorage.setItem(ROOM_STORAGE_KEY, "1");
    const data = sampleDesk(null);
    const titles = [...(data.today.calendar?.events ?? []), ...(data.mind?.concerns ?? [])].map((entry) => entry.title);
    for (const text of [JSON.stringify({ version: 9, regions: [] }), "{ cut sho"]) {
      window.localStorage.setItem(MIND_SAMPLE_STORAGE_KEY, text);
      const html = draw(data).innerHTML;
      for (const title of titles) expect(html.includes(title), title).toBe(false);
      cleanup();
    }
  });

  test("an open card says nothing of a private group it shares", () => {
    const base = keeping(FIELD);
    const mind = base.mind as MindScreenData;
    const set = mind.initial as MindSet;
    // Pottery class, in an open region, is linked to Field notes' group as well.
    const links = { ...set.links, "Projects/Pottery class.md": "g-fieldwork" };
    const concerns = mind.concerns.map((concern) => ({ ...concern, nextStep: null }));
    const data = { ...base, mind: { ...mind, concerns, initial: { ...set, links } } };
    const next = mind.groups.find((group) => group.id === "g-fieldwork")?.nextTask ?? "";
    const cardOf = (root: HTMLElement) => root.querySelector(`[data-mind-card="${POTTERY}"]`)?.textContent ?? "";
    expect(next).not.toBe("");
    expect(cardOf(draw(data))).toContain(next);
    cleanup();
    window.localStorage.setItem(ROOM_STORAGE_KEY, "1");
    const shown = cardOf(draw(data));
    expect(shown).toContain("Pottery class");
    expect(shown).not.toContain(next);
  });

  test("Undo does not name a person who was unmuted before room view", () => {
    const base = sampleDesk(null);
    const mind = base.mind as MindScreenData;
    const set = mind.initial as MindSet;
    const initial = {
      ...set,
      cards: set.cards.filter((card) => card.id !== "concern:People/Mira Okafor.md"),
      muted: ["People/Mira Okafor.md"],
    };
    const root = draw({ ...base, mind: { ...mind, initial } });
    act(() => void fireEvent.click(root.querySelector("[data-mind-muted] button") as HTMLElement));
    const undo = () => root.querySelector("[data-mind-undo]")?.getAttribute("title") ?? "";
    expect(undo()).toContain("Mira Okafor");
    act(() => void fireEvent.click(root.querySelector("[data-mind-room]") as HTMLElement));
    expect(undo()).not.toContain("Mira");
    expect(root.innerHTML).not.toContain("Mira");
  });

  test("the Mind and the rest of the desk use the same word", () => {
    expect(MIND_COPY.privateHidden).toBe(ROOM_PRIVATE);
    expect(MIND_COPY.privateCard.toLowerCase()).toContain(ROOM_PRIVATE.toLowerCase());
  });

  test("a press on a private stop is not named by what the desk says next", () => {
    window.localStorage.setItem(ROOM_STORAGE_KEY, "1");
    const data = keeping(POTTERY, FIELD);
    const root = draw(data, "today");
    const done = [...root.querySelectorAll<HTMLButtonElement>("button")].filter((button) => button.textContent === "Done");
    if (done[0] !== undefined) act(() => void fireEvent.click(done[0]));
    for (const name of privateNames(data)) expect(root.querySelector("[role='status']")?.textContent).not.toContain(name);
  });

  test("no amount of money is on the desk, and the panes say why", () => {
    const figures = [...draw(sampleDesk(null), "money").querySelectorAll(".v2-money-accounts .v2-money-fig, .v2-money-ledger .v2-money-fig")]
      .map((figure) => figure.textContent ?? "")
      .filter((text) => text.length > 3);
    expect(figures.length).toBeGreaterThan(2);
    cleanup();
    window.localStorage.setItem(ROOM_STORAGE_KEY, "1");
    const root = draw(sampleDesk(null), "money");
    expect(root.querySelector(".v2-money-accounts, .v2-money-ledger")).toBeNull();
    for (const figure of figures) expect(root.textContent?.includes(figure), figure).toBe(false);
    expect(root.textContent).toContain(DESK_COPY.moneyHidden);
    expect(root.textContent).not.toContain(DESK_COPY.noMoney);
  });

  test("a desk that cannot say what is private names nothing", () => {
    window.localStorage.setItem(ROOM_STORAGE_KEY, "1");
    const titles = (sampleDesk(null).today.calendar?.events ?? []).map((event) => event.title);
    const noMind = draw({ ...sampleDesk(null), mind: null }).innerHTML;
    for (const title of titles) expect(noMind.includes(title), title).toBe(false);
    cleanup();
    // The vault did not answer, and the board still holds private cards.
    const data = keeping(POTTERY);
    const silent = draw({ ...data, mind: { ...(data.mind as MindScreenData), concerns: [], groups: [], vaultReadAt: null } });
    for (const title of titles) expect(silent.querySelector(".v2-cal")?.innerHTML.includes(title), title).toBe(false);
  });

  test("turning room view on and off keeps every pane mounted", () => {
    const root = draw(sampleDesk(null));
    const calendar = root.querySelector(".v2-cal");
    const button = root.querySelector<HTMLButtonElement>("[data-mind-room]") as HTMLButtonElement;
    act(() => void fireEvent.click(button));
    expect(root.querySelector(".v2-desk")?.hasAttribute("data-room")).toBe(true);
    expect(root.querySelector(".v2-cal")).toBe(calendar);
    act(() => void fireEvent.click(button));
    expect(root.querySelector(".v2-desk")?.hasAttribute("data-room")).toBe(false);
    expect(root.querySelector(".v2-cal")).toBe(calendar);
  });
});

describe("the first frame", () => {
  const element = (data: DeskScreenData, room?: RoomStart) =>
    createElement(DeskClient, { data, initial: EMPTY_TILE_SET, date: null, room });

  test("is room view when this device's cookie or the address says so, and names nothing yet", () => {
    const data = sampleDesk(null);
    const words = [
      ...(data.today.calendar?.events ?? []).map((event) => event.title),
      ...data.today.input.candidates.map((candidate) => candidate.title),
      ...(data.mind?.concerns ?? []).map((concern) => concern.title),
    ];
    for (const start of [roomStart("1", undefined), roomStart(null, "1")]) {
      const html = renderToString(element(data, start));
      expect(html).toContain('data-room=""');
      for (const word of words) expect(html.includes(word), word).toBe(false);
    }
    const plain = renderToString(element(data, roomStart("0", "1")));
    expect(plain).not.toContain('data-room=""');
    expect(words.some((word) => plain.includes(word))).toBe(true);
  });

  test("hydrates without a mismatch, then shows what is not private", async () => {
    const data = sampleDesk(null);
    window.localStorage.setItem(ROOM_STORAGE_KEY, "1");
    const box = document.createElement("div");
    document.body.append(box);
    box.innerHTML = renderToString(element(data, roomStart(null, "1")));
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const recovered: unknown[] = [];
    let root: ReturnType<typeof hydrateRoot> | null = null;
    await act(async () => {
      root = hydrateRoot(box, element(data, roomStart(null, "1")), { onRecoverableError: (error) => recovered.push(error) });
    });
    expect(recovered).toEqual([]);
    expect(errors.mock.calls.filter(([text]) => /hydrat/i.test(String(text)))).toEqual([]);
    expect(box.querySelector(".v2-desk")?.hasAttribute("data-room")).toBe(true);
    expect(box.querySelector(".v2-cal")?.textContent).toContain("Print shop shift");
    await act(async () => root?.unmount());
    box.remove();
  });

  test("the address wins on its page and is not saved; the switch then belongs to the device again", () => {
    window.history.replaceState(null, "", "/v2/desk?room=1");
    const root = draw(sampleDesk(null), "mind", roomStart("1", undefined));
    expect(root.querySelector(".v2-desk")?.hasAttribute("data-room")).toBe(true);
    expect(window.localStorage.getItem(ROOM_STORAGE_KEY)).toBeNull();
    act(() => void fireEvent.click(root.querySelector("[data-mind-room]") as HTMLElement));
    expect(root.querySelector(".v2-desk")?.hasAttribute("data-room")).toBe(false);
    expect(window.localStorage.getItem(ROOM_STORAGE_KEY)).toBe("0");
    expect(window.location.search).toBe("");
  });

  test("a page the address put in room view still asks for it when the layout changes, so a reload names nothing", () => {
    const toWeek = (root: HTMLElement) =>
      [...root.querySelectorAll<HTMLAnchorElement>(".v2-desk-rail a")].find((link) => link.textContent?.startsWith("Week")) as HTMLElement;
    window.history.replaceState(null, "", "/v2/desk?room=1");
    const root = draw(sampleDesk(null), "mind", roomStart("1", undefined));
    act(() => void fireEvent.click(toWeek(root)));
    const asked = new URLSearchParams(window.location.search);
    expect([asked.get("layout"), asked.get("room")]).toEqual(["week", "1"]);
    const other = root.querySelector<HTMLAnchorElement>(".v2-cal a[href*='week=']");
    expect(new URL(other?.getAttribute("href") ?? "", "http://x").searchParams.get("room")).toBe("1");
    cleanup();
    // A device in room view by its own choice needs nothing in the address.
    window.localStorage.clear();
    window.history.replaceState(null, "", "/v2/desk");
    const own = draw(sampleDesk(null), "mind", roomStart(null, "1"));
    act(() => void fireEvent.click(toWeek(own)));
    expect(window.location.search).toContain("layout=week");
    expect(window.location.search).not.toContain("room");
    window.history.replaceState(null, "", "/");
  });

  test("the device's choice is copied to the cookie the server reads, on every visit", () => {
    const written: string[] = [];
    vi.spyOn(document, "cookie", "set").mockImplementation((value) => void written.push(value));
    window.localStorage.setItem(ROOM_STORAGE_KEY, "1");
    const root = draw(sampleDesk(null));
    expect(written.filter((line) => line.startsWith(ROOM_COOKIE)).at(-1)).toBe(roomCookie(true, false));
    act(() => void fireEvent.click(root.querySelector("[data-mind-room]") as HTMLElement));
    expect(written.filter((line) => line.startsWith(ROOM_COOKIE)).at(-1)).toBe(roomCookie(false, false));
  });

  test("how a request asks", () => {
    expect(roomStart(null, undefined)).toEqual({ asked: null, saved: false });
    expect(roomStart("1", undefined)).toEqual({ asked: true, saved: false });
    expect(roomStart("0", "1")).toEqual({ asked: false, saved: true });
    expect(roomStart("yes", "true")).toEqual({ asked: null, saved: false });
    expect(roomCookie(true, true)).toBe("mb-v2-room=1; Path=/v2; Max-Age=31536000; SameSite=Lax; Secure");
    expect(roomCookie(false, false)).toBe("mb-v2-room=; Path=/v2; Max-Age=0; SameSite=Lax");
  });
});
