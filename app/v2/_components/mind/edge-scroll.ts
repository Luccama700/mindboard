// Scrolling the list under a held thing, for every drag on the Mind (a card, a
// region). Near the top or bottom edge of what scrolls, each frame moves it a
// little, faster nearer the edge, and says so, so the drag can aim again.
//
// WHAT SCROLLS. The scrolling part of the page under the pointer; when there is
// none there (a finger that slid up onto the phone's top line, or down onto its
// bar), the part the thing was picked up in, as long as the pointer is still
// above or below it. A finger never has to stop exactly inside a list to keep
// it moving.
//
// WHERE THE EDGE IS. The Mind's own bar sticks to the top of the list and covers
// what scrolls under it, so the top edge starts below the bar.

/** How near an edge of the scrolling list a held thing scrolls it. */
export const EDGE_PX = 48;
/** The furthest it scrolls in one frame of a 60 Hz screen. */
const EDGE_SPEED_PX = 14;
const FRAME_MS = 1000 / 60;

export interface Scroller {
  el: Element;
  top: number;
  bottom: number;
}

function boxOf(el: Element): Scroller {
  const rect = el.getBoundingClientRect();
  const top = Math.max(0, rect.top);
  const bottom = Math.min(window.innerHeight, rect.bottom);
  // A bar that sticks inside this list (not one further down a list inside it).
  const bar = el.querySelector(".v2-mind-bar")?.getBoundingClientRect();
  const under = bar !== undefined && bar.height > 0 && bar.top <= top + 1 && bar.bottom > top ? bar.bottom : top;
  return { el, top: under, bottom };
}

/** The nearest scrolling box an element is in, or null when only the page is left. */
export function scrollingParent(from: Element | null): Element | null {
  let el = from;
  while (el !== null && el !== document.documentElement && el !== document.body) {
    if (el instanceof HTMLElement && el.scrollHeight > el.clientHeight + 1) {
      const overflow = window.getComputedStyle(el).overflowY;
      if (overflow === "auto" || overflow === "scroll") return el;
    }
    el = el.parentElement;
  }
  return null;
}

/** What a pointer at a point scrolls. `home` is the list the held thing was picked up in. */
export function scrollerAt(x: number, y: number, home: Element | null): Scroller | null {
  if (typeof document === "undefined" || typeof document.elementFromPoint !== "function") return null;
  const under = scrollingParent(document.elementFromPoint(x, y));
  if (under !== null) return boxOf(under);
  if (home !== null && home.isConnected) {
    const rect = home.getBoundingClientRect();
    if (x >= rect.left && x <= rect.right) return boxOf(home);
  }
  const page = document.scrollingElement;
  if (!page || page.scrollHeight <= page.clientHeight + 1) return null;
  return { el: page, top: 0, bottom: window.innerHeight };
}

/**
 * How far to scroll in one frame for a pointer at `y`: 0 away from the edges,
 * and 0 when the list is already as far as it goes that way.
 */
export function edgeSpeed(y: number, scroller: Scroller): number {
  const { el, top, bottom } = scroller;
  if (bottom - top < EDGE_PX * 3) return 0;
  const speed = (into: number) => Math.ceil(EDGE_SPEED_PX * Math.min(1, into / EDGE_PX));
  if (y < top + EDGE_PX) return el.scrollTop > 0 ? -speed(top + EDGE_PX - y) : 0;
  if (y > bottom - EDGE_PX) {
    const room = el.scrollHeight - el.clientHeight - el.scrollTop;
    return room > 1 ? speed(y - (bottom - EDGE_PX)) : 0;
  }
  return 0;
}

export interface EdgeScroll {
  /** The pointer is here now. True when it is at an edge that scrolls. */
  at(x: number, y: number): boolean;
  stop(): void;
}

/**
 * One drag's edge scrolling. `onScrolled` runs after every step with the last
 * place of the pointer, which has not moved while the list did.
 */
export function edgeScroll(home: Element | null, onScrolled: (x: number, y: number) => void): EdgeScroll {
  let frame: number | null = null;
  let last: number | null = null;
  let point: { x: number; y: number } | null = null;

  function step(time: number) {
    frame = null;
    if (point === null) return;
    const scroller = scrollerAt(point.x, point.y, home);
    const speed = scroller === null ? 0 : edgeSpeed(point.y, scroller);
    if (scroller === null || speed === 0) {
      last = null;
      return;
    }
    // The same pace on a 60 and a 120 Hz screen; a long pause is one frame's worth of three.
    const share = last === null || !(time > last) ? 1 : Math.min(3, (time - last) / FRAME_MS);
    last = time;
    const before = scroller.el.scrollTop;
    scroller.el.scrollTop = before + (speed < 0 ? Math.floor(speed * share) : Math.ceil(speed * share));
    if (scroller.el.scrollTop === before) {
      last = null;
      return;
    }
    onScrolled(point.x, point.y);
    frame = window.requestAnimationFrame(step);
  }

  return {
    at(x, y) {
      point = { x, y };
      const scroller = scrollerAt(x, y, home);
      const edge = scroller !== null && edgeSpeed(y, scroller) !== 0;
      if (edge && frame === null && typeof window.requestAnimationFrame === "function") {
        frame = window.requestAnimationFrame(step);
      }
      return edge;
    },
    stop() {
      if (frame !== null) window.cancelAnimationFrame(frame);
      frame = null;
      last = null;
      point = null;
    },
  };
}
