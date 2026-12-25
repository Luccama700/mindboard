"use client";

// Thoughts put down on the board, written to the vault.
//
// THE WORDS ARE NEVER LOST. A thought goes into the tray first, where it is
// saved with the board, and only then to the vault. When the vault does not
// take it, it stays an idea of this browser's, says so, and can be sent again.
//
// WHICH NOTE A THOUGHT BECAME is kept beside the board, not on it (under the
// board's key plus "-written"), so Undo can go back past the thought without
// forgetting that its note exists: nothing here can take a note back.
//
// Only the live source writes. On the sample a thought stays on the board.

import { useCallback, useMemo, useRef, useState, useSyncExternalStore } from "react";

import { withFreshIdeas } from "@/app/lib/v2/mind/live";
import type { PutDownResult } from "@/app/lib/v2/mind/note";
import { mindKeyFor } from "@/app/lib/v2/mind/store";
import type { MindScreenData, WrittenIdea } from "@/app/lib/v2/mind/types";

import { useMindServer } from "./mind-server";

export const WRITTEN_SUFFIX = "-written";
/** Enough to outlast any Undo; older ones are on the board with their note already. */
const MAX_WRITTEN = 200;

const listeners = new Set<() => void>();
function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

function parseWritten(text: string | null): WrittenIdea[] {
  try {
    const list = JSON.parse(text ?? "[]") as unknown;
    if (!Array.isArray(list)) return [];
    return (list as WrittenIdea[]).filter((idea) =>
      [idea?.id, idea?.path, idea?.text, idea?.at].every((value) => typeof value === "string" && value !== ""),
    );
  } catch {
    return [];
  }
}

export type ThoughtState = "saving" | "saved" | Extract<PutDownResult, { ok: false }>["why"] | null;

export interface Thoughts {
  /** The source's data, with what this browser has written since. */
  data: MindScreenData;
  /** True when a thought can be written to the vault at all. */
  live: boolean;
  /** How the last one went. */
  state: ThoughtState;
  /** Write these to the vault, one after the other. Each must already be on the board. */
  write(ideas: ReadonlyArray<{ id: string; text: string }>): Promise<void>;
}

export function useThoughts(source: MindScreenData): Thoughts {
  const { putThoughtDown } = useMindServer();
  const live = source.account !== undefined && source.sample !== true;
  const { account } = source;
  const key = mindKeyFor(source) + WRITTEN_SUFFIX;
  const read = useCallback(() => {
    if (!live) return null;
    try {
      return window.localStorage.getItem(key);
    } catch {
      return null;
    }
  }, [key, live]);
  const stored = useSyncExternalStore(subscribe, read, () => null);
  // Written in this page, for a browser whose storage refuses.
  const [here, setHere] = useState<readonly WrittenIdea[]>([]);
  const data = useMemo(() => {
    const kept = parseWritten(stored);
    const ids = new Set(kept.map((idea) => idea.id));
    return withFreshIdeas(source, [...kept, ...here.filter((idea) => !ids.has(idea.id))]);
  }, [source, stored, here]);

  const [state, setState] = useState<ThoughtState>(null);
  /** On their way, or written: a second press never makes a second note. */
  const sent = useRef(new Set<string>());
  /** When each was first tried: a try whose answer was lost may have landed, and the next one must be known as the same thought. */
  const tried = useRef(new Map<string, string>());
  const write = useCallback(
    async (ideas: ReadonlyArray<{ id: string; text: string }>) => {
      if (!live) return;
      for (const { id, text } of ideas) {
        if (sent.current.has(id)) continue;
        sent.current.add(id);
        setState("saving");
        const first = tried.current.get(id) ?? new Date().toISOString();
        tried.current.set(id, first);
        let result: PutDownResult;
        try {
          result = await putThoughtDown(text, account, first);
        } catch {
          result = { ok: false, why: "failed" };
        }
        if (!result.ok) {
          sent.current.delete(id);
          setState(result.why);
          return;
        }
        const idea: WrittenIdea = { id, path: result.path, text, at: result.at };
        setHere((old) => [...old, idea]);
        try {
          const next = [...parseWritten(window.localStorage.getItem(key)), idea].slice(-MAX_WRITTEN);
          window.localStorage.setItem(key, JSON.stringify(next));
        } catch {
          // Known in this page only. The next load finds the note in the vault.
        }
        for (const listener of listeners) listener();
        setState("saved");
      }
    },
    [key, live, account, putThoughtDown],
  );
  return { data, live, state, write };
}
