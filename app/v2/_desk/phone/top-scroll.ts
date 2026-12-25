"use client";

import { useEffect } from "react";

// On a phone the top of the desk (what went wrong, the next card) stood still
// over the pane and took a third of the screen. Now it scrolls with the pane,
// as if it were the pane's first lines.
//
// It is drawn once, outside the panes, so it is laid over the pane's own top:
// the workspace starts under the bar, the pane's content starts below the top
// (`--v2-top-h`, read by phone.css), and the top moves up by what the pane has
// scrolled. Nothing changes size while a finger moves, so nothing jumps.

const TOP = ".v2-desk > .v2-desk-notes-compact, .v2-desk .v2-guide-compact";
const PANE = ".v2-desk-work .v2-pane-body";

/** How far the top is moved: with the pane, and never further than it is tall. */
export function topShift(scrollTop: number, height: number): number {
  return -Math.min(scrollTop, height);
}

/** Lets the top scroll with the pane in front. Looked at afresh after every render of the bar. */
export function useTopScroll(): void {
  useEffect(() => {
    const root = document.querySelector<HTMLElement>(".v2-desk");
    if (root === null) return undefined;
    const parts = [...root.querySelectorAll<HTMLElement>(TOP)];
    let height = 0;

    const follow = (pane: HTMLElement | undefined) => {
      const shift = height === 0 || pane === undefined ? 0 : topShift(pane.scrollTop, height);
      for (const part of parts) part.style.transform = shift === 0 ? "" : `translateY(${shift}px)`;
    };
    const shown = () => [...root.querySelectorAll<HTMLElement>(PANE)].find((pane) => pane.offsetHeight > 0);

    const measure = () => {
      // The three moves stand between the top and the pane while they are open,
      // and what is typed has the screen to itself: the top is then as it was.
      const phone = !window.matchMedia("(min-width: 1024px)").matches;
      const moves = root.querySelector<HTMLElement>(":scope > .v2-moves");
      const free = phone && (moves === null || moves.offsetHeight === 0);
      height = free ? parts.reduce((sum, part) => sum + part.offsetHeight, 0) : 0;
      if (height === 0) root.style.removeProperty("--v2-top-h");
      else root.style.setProperty("--v2-top-h", `${height}px`);
      follow(shown());
    };

    const onScroll = (event: Event) => {
      // A list or a field inside the pane scrolls on its own.
      if (event.target instanceof HTMLElement && event.target.matches(PANE)) follow(event.target);
    };

    measure();
    const sizes = typeof ResizeObserver === "function" ? new ResizeObserver(measure) : null;
    for (const part of parts) sizes?.observe(part);
    window.addEventListener("resize", measure);
    root.addEventListener("scroll", onScroll, { capture: true, passive: true });
    return () => {
      sizes?.disconnect();
      window.removeEventListener("resize", measure);
      root.removeEventListener("scroll", onScroll, { capture: true });
    };
  });
}
