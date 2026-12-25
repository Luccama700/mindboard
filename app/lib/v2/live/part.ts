import "server-only";

// One part of the live desk, read on its own: it has a time limit, and when it
// fails it says so and costs the desk nothing else.
//
// WHAT A FAILURE MAY SAY. A sentence from ./words.ts on the screen and a short
// class in the log. Never the error's own message: a database message can carry
// a row's value, and a provider's can name the account.

import type { Instant } from "../types";

/** How long each part gets, in milliseconds. They run side by side, after the first two. */
export const PART_LIMIT_MS = {
  /** The zone and the day's rules: everything else waits for these. */
  settings: 5_000,
  rows: 7_000,
  calendar: 8_000,
  money: 9_000,
  /** The vault. Its reader keeps its own, shorter limits; this is the backstop. */
  mind: 15_000,
} as const;

export type PartLimits = Readonly<Record<keyof typeof PART_LIMIT_MS, number>>;

/** Why a part is missing: it did not answer in time, or it answered with an error. */
export type Missing = "late" | "failed" | "calendar-off";

export type Part<T> =
  | { ok: true; value: T; readAt: Instant }
  | { ok: false; why: Missing };

/** A read the database refused. Carries no text of its own on purpose. */
export class LiveReadError extends Error {
  constructor(readonly why: Missing = "failed") {
    super("a live read failed");
    this.name = "LiveReadError";
  }
}

class LateError extends LiveReadError {
  constructor() {
    super("late");
    this.name = "LateError";
  }
}

/** `work`, or a LateError once `ms` have gone by. The work itself is not stopped, only not waited for. */
function within<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new LateError()), ms);
  });
  // Promise.race handles `work` too, so a late rejection raises nothing.
  return Promise.race([work, limit]).finally(() => clearTimeout(timer));
}

/**
 * Runs one part and never throws. `now` is the request's clock: what was read is
 * at least as new as that, and it is the age the desk shows.
 */
export async function part<T>(
  name: string,
  now: Instant,
  ms: number,
  work: () => Promise<T>,
): Promise<Part<T>> {
  try {
    return { ok: true, value: await within(work(), ms), readAt: now };
  } catch (error) {
    const why = error instanceof LiveReadError ? error.why : "failed";
    console.warn(`v2 live: ${name} ${why} (${error instanceof Error ? error.name : typeof error})`);
    return { ok: false, why };
  }
}

/** The part's value, or `fallback` when it is missing. */
export function valueOr<T, F>(read: Part<T>, fallback: F): T | F {
  return read.ok ? read.value : fallback;
}
