// The top of the phone: what an account's own desk always says is under More,
// what went wrong stays over the pane, and the top goes away while the pane is
// scrolled. jsdom lays nothing out, so heights are given by hand.

import { createElement } from "react";

import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test } from "vitest";

import { sampleDesk } from "@/app/lib/v2/fixtures/sample-desk";
import { EMPTY_TILE_SET } from "@/app/lib/v2/tiles";
import type { DeskScreenData } from "@/app/lib/v2/view/desk-data";
import { DeskClient } from "@/app/v2/_desk/desk-client";
import { AWAY_AT, BACK_AT, topAway } from "@/app/v2/_desk/phone/top-away";

const NOTICE = "Read from your account at 08:54.";

beforeEach(() => {
  window.localStorage.clear();
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    writable: true,
    value: (query: string) => ({
      media: query,
      matches: 390 >= Number(/min-width:\s*(\d+)px/.exec(query)?.[1] ?? Number.NaN),
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => true,
    }),
  });
});
afterEach(cleanup);

function draw(live: boolean, notes: string[] = []) {
  const sample = sampleDesk(null);
  const data: DeskScreenData = { ...sample, notes, today: { ...sample.today, notice: NOTICE, liveClock: live } };
  return render(createElement(DeskClient, { data, initial: EMPTY_TILE_SET, date: null })).container;
}

describe("what stands over the pane on a phone", () => {
  test("an account's own desk says when it was read under More, and nothing over the pane", () => {
    const root = draw(true);
    expect(root.querySelector(".v2-desk-notes-compact")).toBeNull();
    const about = root.querySelector("#v2-phone-more .v2-phone-about")?.textContent ?? "";
    expect(about).toContain(NOTICE);
    expect(about).toMatch(/Vault read|Calendar read/);
    // The big screen's rail has it as before.
    expect(root.querySelector(".v2-desk-notes-rail")?.textContent).toContain(NOTICE);
  });

  test("what could not be read stays over the pane, on its own", () => {
    const root = draw(true, ["Your calendar could not be read just now."]);
    expect(root.querySelector(".v2-desk-notes-compact")?.textContent).toBe("Your calendar could not be read just now.");
  });

  test("the sample still says over the pane that it is one, once", () => {
    const root = draw(false);
    expect(root.querySelector(".v2-desk-notes-compact")?.textContent).toContain(NOTICE);
    expect(root.querySelector(".v2-phone-about")?.textContent).not.toContain(NOTICE);
  });

  test("the row under the card holds what waits and not how fresh things are", () => {
    const root = draw(true);
    expect(root.querySelector(".v2-next-rest")?.textContent).not.toMatch(/Vault|Calendar/);
    expect(root.querySelector('.v2-next-rest [data-part="asks"]')).not.toBeNull();
  });
});

describe("the top goes away while the pane is scrolled", () => {
  const pane = (scrollTop: number, scrollHeight = 2000) => ({ scrollTop, scrollHeight, clientHeight: 500 });

  test("away past one mark, back at another, and never on a pane that would stop scrolling", () => {
    expect(topAway(false, pane(AWAY_AT), 120)).toBe(false);
    expect(topAway(false, pane(AWAY_AT + 1), 120)).toBe(true);
    expect(topAway(true, pane(BACK_AT + 1), 0)).toBe(true);
    expect(topAway(true, pane(BACK_AT), 0)).toBe(false);
    expect(topAway(false, pane(60, 640), 120)).toBe(false);
  });

  test("a scrolled pane marks the desk, the top of it takes the mark off, and a list inside does nothing", () => {
    const root = draw(true);
    const desk = root.querySelector(".v2-desk") as HTMLElement;
    const body = root.querySelector(".v2-desk-work .v2-pane-body") as HTMLElement;
    Object.defineProperty(body, "scrollHeight", { value: 2000 });
    Object.defineProperty(body, "clientHeight", { value: 500 });
    const to = (top: number) => {
      body.scrollTop = top;
      act(() => void fireEvent.scroll(body));
      return desk.dataset.top;
    };
    expect(to(200)).toBe("away");
    expect(to(0)).toBeUndefined();
    const inner = body.appendChild(document.createElement("div"));
    inner.scrollTop = 300;
    act(() => void fireEvent.scroll(inner));
    expect(desk.dataset.top).toBeUndefined();
  });
});
