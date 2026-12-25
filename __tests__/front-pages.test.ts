// The new landing and /try: what they are, where they are, and that playing on
// the sample never touches the person's own desk in the same browser.

import { readFileSync } from "node:fs";
import path from "node:path";

import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import postcss from "postcss";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { LANDING_COPY, SAMPLE_COPY, TRY_COPY } from "@/app/(front)/_components/copy";
import { SampleBoard } from "@/app/(front)/_components/sample-board";
import { oneWeek } from "@/app/(front)/_components/week-param";
import TryPage, { metadata as tryMetadata } from "@/app/(front)/try/page";
import WelcomePage, { metadata as welcomeMetadata } from "@/app/(front)/welcome/page";
import { FRONT_PAGE, MIND_LANDING_PATH, frontPageRedirect, landingRobots } from "@/app/lib/front-page";
import { sampleDesk } from "@/app/lib/v2/fixtures/sample-desk";

const ROOT = path.resolve(__dirname, "..");
const read = (file: string) => readFileSync(path.join(ROOT, file), "utf8");
const search = (query: Record<string, string> = {}) => ({ searchParams: Promise.resolve(query) });

/** A page as the browser ends up with it, its waiting part included. */
async function draw(page: ReactElement) {
  let drawn: ReturnType<typeof render> | undefined;
  await act(async () => {
    drawn = render(page);
  });
  return drawn as ReturnType<typeof render>;
}

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  vi.stubGlobal("ResizeObserver", undefined);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("the switch", () => {
  test("the public front page is the one it has always been, until the owner says otherwise", () => {
    expect(FRONT_PAGE).toBe("classic");
    expect(frontPageRedirect("classic")).toBeNull();
    expect(frontPageRedirect("mind")).toBe(MIND_LANDING_PATH);
  });

  test("the landing is listed by search engines only when it is the front page", () => {
    expect(landingRobots("classic")).toEqual({ index: false, follow: false });
    expect(landingRobots("mind").index).toBe(true);
    expect(welcomeMetadata.robots).toEqual({ index: false, follow: false });
  });

  test("/ asks the switch for a signed out visitor only, before drawing the classic landing", () => {
    const page = read("app/page.tsx");
    const signedOut = page.slice(page.indexOf("if (!user) {"));
    expect(signedOut.indexOf("frontPageRedirect(FRONT_PAGE)")).toBeGreaterThan(0);
    expect(signedOut.indexOf("frontPageRedirect(FRONT_PAGE)")).toBeLessThan(signedOut.indexOf("return <Landing />"));
  });

  test("nothing in the old landing or the login page links to the new pages", () => {
    for (const file of ["landing", "boot-hero", "close-cta", "mcp-bridge"].map((n) => `app/_components/landing/${n}.tsx`)) {
      expect(read(file)).not.toMatch(/\/welcome|\/try\b/);
    }
    expect(read("app/login/page.tsx")).not.toMatch(/\/welcome|\/try\b/);
  });

  test("the sample board is never listed", () => {
    expect(tryMetadata.robots).toBeUndefined();
    expect(read("app/(front)/layout.tsx")).toContain("robots: { index: false, follow: false }");
  });
});

describe("the landing", () => {
  test("says its promise, and both ways in, twice", async () => {
    await draw(WelcomePage(search()));
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(LANDING_COPY.heading);
    const tries = screen.getAllByRole("link", { name: LANDING_COPY.tryIt });
    expect(tries.map((link) => link.getAttribute("href"))).toEqual(["/try", "/try"]);
    expect(screen.getByRole("link", { name: LANDING_COPY.signInGoogle }).getAttribute("href")).toBe("/login");
    for (const point of LANDING_COPY.points) screen.getByRole("heading", { level: 2, name: point.head });
  });

  test("the promise and both ways in never wait for the board", () => {
    // Not async: a page that waits is drawn as the old app's loading screen first.
    const first = renderToStaticMarkup(WelcomePage({ searchParams: new Promise(() => {}) }));
    expect(first).toContain(LANDING_COPY.heading);
    expect(first).toContain(LANDING_COPY.tryIt);
    expect(first).toContain(LANDING_COPY.signInGoogle);
  });

  test("carries the real board, on the sample", async () => {
    const { container } = await draw(WelcomePage(search()));
    expect(container.querySelectorAll("[data-mind-card]").length).toBeGreaterThan(5);
    expect(screen.getByText(SAMPLE_COPY.notice)).toBeTruthy();
  });

  test("leaves out what is not true yet", () => {
    const words = JSON.stringify([LANDING_COPY, SAMPLE_COPY, TRY_COPY]);
    expect(words).not.toMatch(/fills itself|every device|\bsync|privacy policy|private to you/i);
    expect(words).not.toMatch(/[\u2013\u2014]/);
  });
});

describe("/try", () => {
  test("is the board with its name, a way home, a way to sign in, the ? and the colours", async () => {
    const { container } = await draw(TryPage(search()));
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(TRY_COPY.heading);
    expect(screen.getByRole("link", { name: LANDING_COPY.brand }).getAttribute("href")).toBe(MIND_LANDING_PATH);
    expect(screen.getByRole("link", { name: TRY_COPY.signIn }).getAttribute("href")).toBe("/login");
    expect(container.querySelector(".v2-help-button")).not.toBeNull();
    expect(container.querySelector("[data-v2-appearance]")).not.toBeNull();
    expect(container.querySelectorAll('[role="status"]')).toHaveLength(1);
  });

  test("a move is kept under the sample's key only, said once, and undone", async () => {
    const { container } = await draw(TryPage(search()));
    const garden = [...container.querySelectorAll<HTMLElement>("[data-mind-card]")].find((card) =>
      card.textContent?.includes("Garden"),
    ) as HTMLElement;
    fireEvent.click(within(garden).getByRole("button", { name: /Garden/ }));
    fireEvent.click(within(garden).getByRole("menuitem", { name: /^Mute/ }));
    expect(container.querySelector('[role="status"]')?.textContent).toBe("Muted Garden.");
    const keys = Object.keys(window.localStorage);
    expect(keys).toContain("mb-v2-mind-sample");
    expect(keys).not.toContain("mb-v2-mind");
    expect(keys.filter((key) => /tiles|desk/.test(key))).toEqual([]);
    expect(document.cookie).toBe("");
    fireEvent.click(container.querySelector("[data-mind-undo]") as HTMLElement);
    expect(container.textContent).toContain("Garden");
  });

  test("a board of the person's own in this browser is neither read nor changed", () => {
    window.localStorage.setItem("mb-v2-mind", "mine");
    const { container } = render(createElement(SampleBoard, { data: sampleDesk(null), basePath: "/try" }));
    expect(container.textContent).toContain("Pottery class");
    expect(window.localStorage.getItem("mb-v2-mind")).toBe("mine");
  });

  test("the calendar's week links stay on the page", async () => {
    const { container } = await draw(TryPage(search()));
    const links = [...container.querySelectorAll<HTMLAnchorElement>(".v2-cal-link")].map((a) => a.getAttribute("href"));
    expect(links.length).toBeGreaterThan(0);
    for (const href of links) expect(href).toMatch(/^\/try\?week=\d{4}-\d{2}-\d{2}$/);
  });

  test("a phone switches between the two halves", () => {
    const { container } = render(createElement(SampleBoard, { data: sampleDesk(null), basePath: "/try" }));
    const panes = container.querySelector(".front-panes") as HTMLElement;
    expect(panes.dataset.half).toBe("mind");
    const halves = screen.getByRole("group", { name: SAMPLE_COPY.halves });
    fireEvent.click(within(halves).getByRole("button", { name: SAMPLE_COPY.calendar }));
    expect(panes.dataset.half).toBe("calendar");
  });

  test("the three moves asked for again on the Calendar bring the Mind back, and it can still be left", async () => {
    window.localStorage.setItem("mb-v2-moves", JSON.stringify({ version: 1, seen: true, done: true, at: null, hints: [] }));
    const { container } = await draw(TryPage(search()));
    const panes = container.querySelector(".front-panes") as HTMLElement;
    const half = (name: string) => within(screen.getByRole("group", { name: SAMPLE_COPY.halves })).getByRole("button", { name });
    fireEvent.click(half(SAMPLE_COPY.calendar));
    fireEvent.click(container.querySelector(".v2-help-button") as HTMLElement);
    fireEvent.click(container.querySelector(".v2-help-replay") as HTMLElement);
    expect(container.querySelector(".v2-moves")).not.toBeNull();
    expect(panes.dataset.half).toBe("mind");
    fireEvent.click(half(SAMPLE_COPY.calendar));
    expect(panes.dataset.half).toBe("calendar");
  });
});

test("only a plain day is a week", () => {
  expect(oneWeek({ week: "2026-04-20" })).toBe("2026-04-20");
  expect(oneWeek({ week: ["2026-04-20"] })).toBeNull();
  expect(oneWeek({ week: "<b>" })).toBeNull();
  expect(oneWeek({})).toBeNull();
});

test("the pages' sheet spells out no colour and stays inside the v2 root", () => {
  const css = read("app/(front)/front.css");
  postcss.parse(css).walkDecls((decl) => {
    expect(decl.value).not.toMatch(/#[0-9a-f]{3,8}\b|\brgba?\(|\bhsla?\(/i);
  });
  postcss.parse(css).walkRules((rule) => {
    for (const selector of rule.selectors) expect(selector.startsWith("[data-v2-root]"), selector).toBe(true);
  });
});
