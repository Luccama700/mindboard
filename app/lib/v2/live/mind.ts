import "server-only";

// The account's own Mind, read for one request: the vault's concerns, the task
// groups, and the thoughts put down from the board.
//
// ONE FUNCTION, AND A PART THAT FAILS IS SAID, NOT THROWN. `loadLiveMind` gives
// back whatever it could read and marks what it could not (`vault`,
// `groupsUnread`), with a sentence for the desk's notes. So a vault that does
// not answer costs the desk its notes and nothing else.
//
// WHOSE DATA. The caller has already checked who is signed in and hands over
// that person's id and session client. Every query carries the id as well. The
// vault token is read by app/lib/brain/vault.ts, which is the only thing that
// ever opens it, and it is never part of what comes back.
//
// TIME. The desk waits for this, so the vault gets a limit: the list of notes
// first, then as many of the notes themselves as fit. A note that was not read
// in time is still a card, with no date and no next step. Notes are cached by
// content hash, so the next load finds them ready.

import type { SupabaseClient } from "@supabase/supabase-js";

import { openVaultTree, readVaultCredentials, vaultTag, type VaultTree } from "@/app/lib/brain/vault";
import { zonedIso } from "@/app/lib/snapshots/zoned-time";
import {
  ROLE_ORDER,
  concernFrom,
  concernPaths,
  ideaFrom,
  ideaPaths,
  liveFirstBoard,
  mindGroups,
  type LiveGroupRow,
  type LiveTaskRow,
} from "@/app/lib/v2/mind/live";
import { mindAccount } from "./account";
import type { MindConcern, MindIdea, MindScreenData } from "@/app/lib/v2/mind/types";
import type { Instant } from "@/app/lib/v2/types";
import type { Clocks } from "@/app/lib/v2/view/zone";

/** The signed in person, and the client that carries their session. */
export interface LiveMindReader {
  userId: string;
  client: SupabaseClient;
}

/** What the desk has already read, so it is not read twice. Null: it could not be read. */
export interface LiveMindRows {
  /** The account's groups. Archived ones are left out here. */
  groups: readonly LiveGroupRow[] | null;
  /** The account's OPEN tasks. */
  tasks: readonly LiveTaskRow[] | null;
}

/** For `DeskScreenData.notes`. What the groups' failure is called is the desk's to say: it read them. */
export const LIVE_MIND_NOTES = {
  vault: "Your notes could not be read just now.",
  some: "Some notes could not be read in time, so their cards show no date.",
} as const;

export interface LiveMindLimits {
  /** How long the list of notes may take, in milliseconds. */
  treeMs?: number;
  /** How long reading the notes themselves may take after that. */
  notesMs?: number;
}

const TREE_MS = 6_000;
const NOTES_MS = 4_000;
const AT_ONCE = 25;
/** The most notes read for one desk: past this a card has its name only. */
const MAX_READ = 600;
const MAX_IDEAS = 200;

class TooSlow extends Error {}

function within<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new TooSlow()), ms);
  });
  return Promise.race([work, limit]).finally(() => clearTimeout(timer));
}

/** As many notes as fit in the time, in the order given. */
async function readNotes(tree: VaultTree, paths: readonly string[], ms: number): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const queue = paths.slice(0, MAX_READ);
  let at = 0;
  let over = false;
  const worker = async () => {
    while (!over && at < queue.length) {
      const path = queue[at];
      at += 1;
      try {
        const text = await tree.read(path);
        if (!over && text !== null) out.set(path, text);
      } catch {
        // One note that does not answer is one card without a date.
      }
    }
  };
  try {
    await within(Promise.all(Array.from({ length: AT_ONCE }, worker)), ms);
  } catch {
    // Out of time: what was read is used.
  }
  over = true;
  return out;
}

type VaultPart = Pick<MindScreenData, "vaultReadAt" | "concerns" | "ideas" | "vault"> & { note: string | null };

const NO_VAULT = { vaultReadAt: null, concerns: [], ideas: [] };

/**
 * No credentials is the answer both for a vault nobody connected and for a
 * database that refused to say. Asked once more, for a column that is no
 * secret, so a bad minute is never told as "not connected".
 */
async function askFailed(reader: LiveMindReader): Promise<boolean> {
  const { error } = await reader.client
    .from("vault_settings")
    .select("updated_at")
    .eq("user_id", reader.userId)
    .maybeSingle();
  return error !== null;
}

async function readVault(
  reader: LiveMindReader,
  now: Instant,
  { here: timeZone, account }: Clocks,
  limits: LiveMindLimits,
): Promise<VaultPart> {
  try {
    const credentials = await within(readVaultCredentials(reader.client, reader.userId), limits.treeMs ?? TREE_MS);
    if (credentials === null) {
      if (await askFailed(reader)) throw new Error("the vault settings could not be read");
      return { ...NO_VAULT, vault: "not-connected", note: null };
    }
    const tree = await within(openVaultTree(credentials, vaultTag(reader.userId)), limits.treeMs ?? TREE_MS);

    const places = concernPaths(tree.paths).sort((a, b) => ROLE_ORDER.indexOf(a.role) - ROLE_ORDER.indexOf(b.role));
    const thoughts = ideaPaths(tree.paths).slice(0, MAX_IDEAS);
    const wanted = [...thoughts.slice(0, AT_ONCE), ...places.map((place) => place.path), ...thoughts.slice(AT_ONCE)];
    const texts = await readNotes(tree, wanted, limits.notesMs ?? NOTES_MS);

    const concerns = places
      .map((place) => concernFrom(place, texts.get(place.path) ?? null, now, timeZone))
      .filter((concern): concern is MindConcern => concern !== null);
    const ideas = thoughts
      .map((path) => ideaFrom(path, texts.get(path) ?? null, timeZone, account))
      .filter((idea): idea is MindIdea => idea !== null);
    return {
      vaultReadAt: zonedIso(Date.parse(now), timeZone),
      concerns,
      ideas,
      note: texts.size < wanted.length ? LIVE_MIND_NOTES.some : null,
    };
  } catch (error) {
    // The class only: a provider's message can name the repository.
    console.warn(`v2 mind: the vault could not be read (${error instanceof Error ? error.constructor.name : "unknown"})`);
    return { ...NO_VAULT, vault: "unread", note: LIVE_MIND_NOTES.vault };
  }
}

/**
 * What the desk is handed for the Mind, and a sentence for what could not be
 * read of the vault. A vault that was never connected is not a failure:
 * `mind.vault` says so and the pane offers to connect it.
 */
export async function loadLiveMind(
  reader: LiveMindReader,
  now: Instant,
  clocks: Clocks,
  rows: LiveMindRows = { groups: null, tasks: null },
  limits: LiveMindLimits = {},
): Promise<{ mind: MindScreenData; notes: string[] }> {
  const { note, ...vault } = await readVault(reader, now, clocks, limits);
  const unread = rows.groups === null || rows.tasks === null;
  const parts = {
    ...vault,
    groups: rows.groups === null || rows.tasks === null ? [] : mindGroups(rows.groups, rows.tasks),
  };
  return {
    mind: {
      ...parts,
      initial: liveFirstBoard(parts),
      account: mindAccount(reader.userId),
      ...(unread ? { groupsUnread: true } : {}),
    },
    notes: note === null ? [] : [note],
  };
}
