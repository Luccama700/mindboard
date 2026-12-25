// The top of the phone: what an account's own desk always says is under More,
// what went wrong stays over the pane, and the top scrolls with the pane. jsdom lays nothing out, so heights are given by hand.

import { createElement } from "react";

import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test } from "vitest";

import { sampleDesk } from "@/app/lib/v2/fixtures/sample-desk";
import { EMPTY_TILE_SET } from "@/app/lib/v2/tiles";
import type { DeskScreenData } from "@/app/lib/v2/view/desk-data";
import { DeskClient } from "@/app/v2/_desk/desk-client";
import { topShift } from "@/app/v2/_desk/phone/top-scroll";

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

describe("the top scrolls with the pane", () => {
  test("it moves with the pane, no further than it is tall, and down with a pulled one", () => {
    expect([topShift(0, 120), topShift(50, 120), topShift(900, 120), topShift(-20, 120)]).toEqual([-0, -50, -120, 20]);
  });

  test("the pane starts below the top, and scrolling it moves the top and not what a list inside does", () => {
    const height = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetHeight") as PropertyDescriptor;
    Object.defineProperty(HTMLElement.prototype, "offsetHeight", {
      configurable: true,
      get(this: HTMLElement) {
        if (this.matches(".v2-guide-compact")) return 120;
        return this.matches(".v2-pane-body") ? 500 : 0;
      },
    });
    try {
      const root = draw(true);
      const desk = root.querySelector(".v2-desk") as HTMLElement;
      const top = root.querySelector(".v2-guide-compact") as HTMLElement;
      const body = root.querySelector(".v2-desk-work .v2-pane-body") as HTMLElement;
      expect(desk.style.getPropertyValue("--v2-top-h")).toBe("120px");
      const to = (element: HTMLElement, at: number) => {
        element.scrollTop = at;
        act(() => void fireEvent.scroll(element));
        return top.style.transform;
      };
      expect(to(body, 50)).toBe("translateY(-50px)");
      expect(to(body, 700)).toBe("translateY(-120px)");
      expect(to(body, 0)).toBe("");
      expect(to(body.appendChild(document.createElement("div")), 300)).toBe("");
    } finally {
      Object.defineProperty(HTMLElement.prototype, "offsetHeight", height);
    }
  });
});
