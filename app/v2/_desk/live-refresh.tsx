"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

import type { Instant } from "@/app/lib/v2/types";

/** A desk left open is read again after this long. */
export const REFRESH_AFTER_MS = 5 * 60_000;
/** One that comes back to the front, or back online, is read again when it is older than this. */
export const RETURN_AFTER_MS = 60_000;
/** How often an open desk looks at its own age. */
const LOOK_MS = 60_000;
/** A small public file, asked for first to see whether there is a connection at all. */
const PROBE = "/icon.svg";

/** Whether the server can be reached now. Never throws: no answer is a no. */
export async function connected(): Promise<boolean> {
  try {
    return (await fetch(PROBE, { method: "HEAD", cache: "no-store" })).ok;
  } catch {
    return false;
  }
}

/**
 * Keeps a live desk from showing this morning's data this evening.
 *
 * On a phone the desk is an app that is put away and taken out again, and
 * nothing reloads it. So it asks the server again when it comes to the front,
 * and every few minutes while it stays there. What the person did on the page is
 * kept: the tiles, the board and the presses live in the browser, and the day is
 * planned again around the presses (day-provider.tsx).
 *
 * NEVER WITH NO CONNECTION. A refresh that fails makes the router load the page
 * from the network, which would put the browser's own error page where the desk
 * was. So a small file is asked for first, and without an answer the desk stays
 * as it is, with the time it was read on it.
 *
 * NEVER UNDER A FINGER. While a pointer is down (a drag, a press) it waits for
 * the next look.
 */
export function LiveRefresh({ readAt }: { readAt: Instant }) {
  const router = useRouter();

  useEffect(() => {
    // The browser's own clock from when this data arrived, never the difference
    // between two machines' clocks.
    let since = Date.now();
    let down = false;
    let asking = false;
    let over = false;

    const ask = async (after: number) => {
      const held = () => over || down || document.visibilityState !== "visible";
      if (asking || held() || Date.now() - since < after) return;
      asking = true;
      // No connection: the next look asks again.
      if ((await connected()) && !held()) {
        since = Date.now();
        router.refresh();
      }
      asking = false;
    };

    const onDown = () => {
      down = true;
    };
    const onUp = () => {
      down = false;
    };
    const onReturn = () => {
      // A finger that left with the app is not told of here: the swipe that puts
      // a phone's app away can begin on the page and never end on it.
      if (document.visibilityState !== "visible") down = false;
      void ask(RETURN_AFTER_MS);
    };

    const timer = window.setInterval(() => void ask(REFRESH_AFTER_MS), LOOK_MS);
    document.addEventListener("visibilitychange", onReturn);
    window.addEventListener("online", onReturn);
    window.addEventListener("pointerdown", onDown, true);
    window.addEventListener("pointerup", onUp, true);
    window.addEventListener("pointercancel", onUp, true);
    return () => {
      over = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onReturn);
      window.removeEventListener("online", onReturn);
      window.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("pointerup", onUp, true);
      window.removeEventListener("pointercancel", onUp, true);
    };
  }, [router, readAt]);

  return null;
}
