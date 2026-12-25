"use client";

import { useEffect, useState } from "react";

import type { Instant } from "@/app/lib/v2/types";

/**
 * The clock a screen draws its now line with: the instant the source handed
 * over, moved on by the real time that has passed since the screen mounted.
 *
 * WHY IT EXISTS. The only clock read used to be on the server, once per
 * request, so a calendar left open on the TV kept saying 09:30 until somebody
 * reloaded it. This ticks every minute, and again the moment the page is shown
 * after being hidden (a sleeping laptop or a TV that went dark lets a timer
 * fall far behind), so the line is never more than a minute out.
 *
 * WHAT IT NEVER TOUCHES. It moves the line, the "Now" label and nothing else.
 * The planner keeps the instant the source gave it (`input.now`), so a tick can
 * never replan the day or move a block under the user's finger.
 *
 * THE FIRST RENDER IS THE SOURCE'S INSTANT, EXACTLY. On the server and on the
 * first client render this returns `base` untouched, so the HTML the server
 * sent and the tree the browser hydrates agree. Ticking starts in an effect.
 *
 * PINNED UNLESS ASKED. A source that says it is live (`live: true`) ticks. The
 * sample is fixed on purpose, so a screenshot taken tomorrow matches one taken
 * today, and it ticks only when the URL carries `?now=live`. That flag is read
 * here, in the browser, so the pages keep their one gate. Under the flag "now"
 * starts at the sample's 10:20 and runs on in real time from there: it never
 * jumps to the real time of day, which could be off the drawn window.
 *
 * Elapsed time is measured, never counted in ticks, so a timer the browser
 * throttled still lands on the right minute.
 */
export function useNow(base: Instant, options: { live?: boolean } = {}): Instant {
  const live = options.live === true;
  // What the clock last moved on to, and from which base. A reading taken from
  // an older base is ignored, so fresh data shows its own instant at once.
  const [moved, setMoved] = useState<{ base: Instant; now: Instant } | null>(null);

  useEffect(() => {
    if (!live && !nowFlagIsLive(window.location.search)) return;
    const baseMs = Date.parse(base);
    if (Number.isNaN(baseMs)) return;

    const mountedAt = Date.now();
    const update = () =>
      setMoved({ base, now: movedOn(base, baseMs, Date.now() - mountedAt) });
    const onVisible = () => {
      if (document.visibilityState === "visible") update();
    };

    const timer = window.setInterval(update, TICK_MS);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [base, live]);

  return moved !== null && moved.base === base ? moved.now : base;
}

/** How often the clock moves on. A line is never more than this out. */
export const TICK_MS = 60_000;

/** The search parameter that lets the sample's clock run. */
export const NOW_FLAG = "now";
export const NOW_FLAG_LIVE = "live";

/** Does this query string ask for a running clock? Exactly `now=live`, nothing looser. */
export function nowFlagIsLive(search: string): boolean {
  return new URLSearchParams(search).get(NOW_FLAG) === NOW_FLAG_LIVE;
}

/**
 * `base` moved on by `elapsedMs`, written in the base's own offset.
 *
 * The offset is kept because every label downstream is read in the source's
 * zone anyway, and an instant written as "...-07:00" reads the same to a person
 * looking at the HTML as the one the server sent. Whole seconds only: the
 * sources hand over whole seconds, and nothing on screen is finer than a minute.
 */
export function movedOn(base: Instant, baseMs: number, elapsedMs: number): Instant {
  const ms = baseMs + Math.max(0, Math.floor(elapsedMs / 1000) * 1000);
  const offset = OFFSET.exec(base)?.[1] ?? "Z";
  if (offset === "Z" || offset === "z") return new Date(ms).toISOString().replace(".000Z", "Z");
  const sign = offset.startsWith("-") ? -1 : 1;
  const [hours, minutes] = offset.slice(1).split(":").map(Number);
  const shift = sign * (hours * 60 + minutes) * 60_000;
  const wall = new Date(ms + shift).toISOString().slice(0, 19);
  return `${wall}${offset}`;
}

const OFFSET = /([+-]\d{2}:\d{2}|[Zz])$/;
