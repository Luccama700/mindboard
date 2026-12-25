"use client";

// The two things the Mind may ask the server for: open one note, and put one
// thought down in the vault. Whoever mounts the board hands them in.
//
// THE BOARD NEVER IMPORTS THEM. The same board is on /try and the landing, for
// people with no account, and __tests__/front-import-graph.test.ts holds those
// pages to files that cannot reach a server action or a database. So the desk
// provides the real ones (desk-client.tsx), and with nobody providing them both
// answer that it did not work, and nothing is sent.

import { createContext, useContext } from "react";

import type { OpenedNote, PutDownResult } from "@/app/lib/v2/mind/note";

export interface MindServer {
  openMindNote(path: string): Promise<OpenedNote>;
  /**
   * `account` is the one this board was drawn for: the server refuses when somebody else has signed in since.
   * `first` is when this thought was first tried, the same on every try: that is how a retry is known.
   */
  putThoughtDown(words: string, account: string | undefined, first: string): Promise<PutDownResult>;
}

const NOBODY: MindServer = Object.freeze({
  openMindNote: async (): Promise<OpenedNote> => ({ ok: false, why: "failed" }),
  putThoughtDown: async (): Promise<PutDownResult> => ({ ok: false, why: "failed" }),
});

export const MindServerContext = createContext<MindServer>(NOBODY);

export function useMindServer(): MindServer {
  return useContext(MindServerContext);
}
