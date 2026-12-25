// The click a browser sends right after a mouse is let go, as part of the same
// press. After a drop it is not a tap on anything: it goes to whatever holds
// both ends of the drag, and there it would clear the focus or close a menu.
//
// Both ends are never inside one button (a press on a button picks nothing up),
// so a click on a button or a link is always somebody's own, and is let through.

let waiting: (() => void) | null = null;

/** Swallow the click that follows this pointerup (same task). Any later one is a real one. */
export function swallowNextClick(): void {
  letClicksThrough();
  const swallow = (event: MouseEvent) => {
    letClicksThrough();
    if ((event.target as Element | null)?.closest?.("button, a, input, summary")) return;
    event.stopPropagation();
    event.preventDefault();
  };
  const timer = setTimeout(() => letClicksThrough(), 0);
  waiting = () => {
    clearTimeout(timer);
    window.removeEventListener("click", swallow, true);
  };
  window.addEventListener("click", swallow, true);
}

/** A new press, or the board going away: nothing is waited for any more. */
export function letClicksThrough(): void {
  waiting?.();
  waiting = null;
}
