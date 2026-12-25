"use client";

import { useEffect, useSyncExternalStore } from "react";

// What a phone does to the page that a desk on a big screen never sees: a
// keyboard that covers half of it, and a line that goes away while the app has
// no Back button of its own.

/** Whether the desk is drawn for a big screen now. False where nothing can say. */
export function bigScreen(): boolean {
  return typeof window.matchMedia === "function" && window.matchMedia("(min-width: 1024px)").matches;
}

/** Under this many pixels a shorter view is a browser's bar moving, not a keyboard. */
export const KEYBOARD_MIN = 120;

export interface ViewSize {
  height: number;
  width: number;
  scale: number;
}

/**
 * How much of the page the keyboard covers, from how the visible part changed.
 * Only a shorter view of the same width and zoom is a keyboard: a turned phone
 * changes the width and a pinch the scale. 0 for none.
 */
export function keyboardInset(tallest: ViewSize, now: ViewSize): number {
  if (now.width !== tallest.width || now.scale !== tallest.scale) return 0;
  const covered = Math.round(tallest.height - now.height);
  return covered > KEYBOARD_MIN ? covered : 0;
}

/**
 * Keeps a field that is being typed in above the keyboard. iOS draws the
 * keyboard over the page without making it shorter, so the desk is shortened
 * here (`--v2-keyboard`, `data-keyboard`, read by phone.css) and the field is
 * scrolled into what is left. `--v2-view-top` follows the page iOS slid up.
 */
export function useKeyboardFit(): void {
  useEffect(() => {
    const view = window.visualViewport;
    if (view === null || view === undefined) return undefined;
    const size = (): ViewSize => ({ height: view.height, width: view.width, scale: view.scale });
    let tallest = size();
    let up = 0;

    // A window that got shorter itself (a split screen, a small browser window,
    // a browser that shrinks the page for its keyboard) took the desk's 100dvh
    // with it: only what covers the page counts. 0 where nothing is laid out.
    const covered = (now: ViewSize) => {
      const page = document.documentElement.clientHeight;
      return page === 0 || page - now.height > KEYBOARD_MIN;
    };

    const fit = () => {
      const now = size();
      if (now.width !== tallest.width || now.scale !== tallest.scale || now.height > tallest.height) tallest = now;
      const inset = covered(now) ? keyboardInset(tallest, now) : 0;
      const root = document.querySelector<HTMLElement>(".v2-desk");
      if (root === null) return;
      if (inset === 0) {
        if (up === 0) return;
        up = 0;
        delete root.dataset.keyboard;
        root.style.removeProperty("--v2-keyboard");
        root.style.removeProperty("--v2-view-top");
        return;
      }
      root.dataset.keyboard = "up";
      root.style.setProperty("--v2-keyboard", `${inset}px`);
      root.style.setProperty("--v2-view-top", `${Math.max(0, Math.round(view.offsetTop))}px`);
      if (inset === up) return;
      up = inset;
      const field = document.activeElement;
      if (field instanceof HTMLElement && root.contains(field)) field.scrollIntoView?.({ block: "nearest" });
    };

    view.addEventListener("resize", fit);
    view.addEventListener("scroll", fit);
    return () => {
      view.removeEventListener("resize", fit);
      view.removeEventListener("scroll", fit);
    };
  }, []);
}

function onLine(listener: () => void): () => void {
  window.addEventListener("online", listener);
  window.addEventListener("offline", listener);
  return () => {
    window.removeEventListener("online", listener);
    window.removeEventListener("offline", listener);
  };
}

/** Whether the phone says it has a connection. True on the server and in the first render. */
export function useOnline(): boolean {
  return useSyncExternalStore(
    onLine,
    () => navigator.onLine !== false,
    () => true,
  );
}

/**
 * The phone lists the week from Monday, so on a Friday today is four days down:
 * whenever the calendar comes to the front, today is brought to its top.
 */
export function bringToday(): void {
  if (bigScreen()) return;
  document.querySelector(".v2-desk-work .v2-cal-aday[data-today]")?.scrollIntoView?.({ block: "start" });
}

/** Loading the page again; a seam for tests. */
export const phonePage = {
  reload(): void {
    window.location.reload();
  },
};

/** The links the desk answers in the browser, which work without a connection. */
const IN_PAGE = "[data-in-page], .v2-desk-menu-links a";

/**
 * Without a connection, every other link on the desk would end on the browser's
 * error page, and an installed app has no way back from it: the press is held,
 * and `onHeld` says why. A big screen's browser has its own Back, so nothing is
 * held there.
 */
export function useHoldLinks(online: boolean, onHeld: () => void): void {
  useEffect(() => {
    if (online) return undefined;
    const hold = (event: MouseEvent) => {
      const link = event.target instanceof Element ? event.target.closest(".v2-desk a[href]") : null;
      if (link === null || link.matches(IN_PAGE) || bigScreen()) return;
      event.preventDefault();
      event.stopPropagation();
      onHeld();
    };
    document.addEventListener("click", hold, true);
    return () => document.removeEventListener("click", hold, true);
  }, [online, onHeld]);
}
