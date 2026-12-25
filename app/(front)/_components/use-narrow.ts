"use client";

import { useSyncExternalStore } from "react";

/** Below this the board shows one half at a time (front.css says the same). */
export const NARROW_QUERY = "(max-width: 1023.98px)";

function subscribe(listener: () => void): () => void {
  if (typeof window.matchMedia !== "function") return () => {};
  const query = window.matchMedia(NARROW_QUERY);
  query.addEventListener("change", listener);
  return () => query.removeEventListener("change", listener);
}

function read(): boolean {
  return typeof window.matchMedia === "function" && window.matchMedia(NARROW_QUERY).matches;
}

function readOnServer(): boolean {
  return false;
}

/** Whether the window is a phone's. False on the server and in the first render. */
export function useNarrow(): boolean {
  return useSyncExternalStore(subscribe, read, readOnServer);
}
