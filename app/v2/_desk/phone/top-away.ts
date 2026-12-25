"use client";

import { useEffect } from "react";

// On a phone the top of the desk (what went wrong, the next card) stood still
// over the pane and took a third of the screen. It belongs to the top of the
// pane: scrolled down, it is away; back at the top, it is there again.

/** Scrolled this far, the top goes. */
export const AWAY_AT = 32;
/** And it comes back only here, so a finger resting near the edge never flickers it. */
export const BACK_AT = 4;

export interface Scrolled {
  scrollTop: number;
  scrollHeight: number;
  clientHeight: number;
}

/**
 * Whether the top is away now. `height` is what it takes: a pane that would no
 * longer scroll once it had that room keeps the top, because the browser would
 * put it back at 0 and the top would come and go for ever.
 */
export function topAway(was: boolean, pane: Scrolled, height: number): boolean {
  if (was) return pane.scrollTop > BACK_AT;
  return pane.scrollTop > AWAY_AT && pane.scrollHeight - pane.clientHeight - height > AWAY_AT;
}

const TOP = ".v2-desk > .v2-desk-notes-compact, .v2-desk .v2-guide-compact";

/** Follows the pane on screen; `view` names the view and pane, and a new one is looked at afresh. */
export function useTopAway(view: string): void {
  useEffect(() => {
    const root = document.querySelector<HTMLElement>(".v2-desk");
    if (root === null) return undefined;

    const look = (pane: HTMLElement) => {
      const was = root.dataset.top === "away";
      let height = 0;
      if (!was) for (const part of root.querySelectorAll<HTMLElement>(TOP)) height += part.offsetHeight;
      const away = topAway(was, pane, height);
      if (away === was) return;
      if (away) root.dataset.top = "away";
      else delete root.dataset.top;
    };

    const onScroll = (event: Event) => {
      const pane = event.target;
      // A list or a field inside the pane scrolls on its own.
      if (pane instanceof HTMLElement && pane.matches(".v2-desk-work .v2-pane-body")) look(pane);
    };

    // The view that just opened may be somewhere down already.
    const shown = [...root.querySelectorAll<HTMLElement>(".v2-desk-work .v2-pane-body")].find((pane) => pane.offsetHeight > 0);
    if (shown === undefined) delete root.dataset.top;
    else look(shown);

    root.addEventListener("scroll", onScroll, { capture: true, passive: true });
    return () => root.removeEventListener("scroll", onScroll, { capture: true });
  }, [view]);
}
