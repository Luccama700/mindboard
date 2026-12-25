"use server";

// The desk's Mind, from the browser: open one note, and put one thought down.
//
// EACH IS AN ENDPOINT OF ITS OWN, so each asks who is signed in and works on
// that person's vault only. Nothing the browser sends says whose vault it is.
// The write also takes the account its page was drawn for, and is refused when
// somebody else has signed in since; a note is read from the vault of whoever is
// signed in now.
//
// BOTH ARE SHUT WITH THE DESK (app/lib/v2/live-switch.ts): an endpoint outlives
// the page it was made for.
//
// EACH ANSWERS IN TIME. A vault that says nothing would leave the page on
// "Opening the note." for as long as the host lets a request run.
//
// THE ONLY WRITE IS THE CAPTURE THAT ALREADY EXISTS (app/lib/mcp/brain.ts): it
// can create a new note in the Inbox and can do nothing else. A note is never
// changed, moved or deleted from here.

import { captureToBrainFor } from "@/app/lib/mcp/brain";
import { openVaultTree, readVaultCredentials, vaultTag } from "@/app/lib/brain/vault";
import { buildResolver, parseFrontmatter, rewriteWikilinks } from "@/app/lib/brain/parse";
import { IDEA_SOURCE, ideaTitle } from "@/app/lib/v2/mind/live";
import { MAX_PATH, MAX_TEXT } from "@/app/lib/v2/mind/parse";
import { findNotePath, firstTry, type OpenedNote, type PutDownResult } from "@/app/lib/v2/mind/note";
import { mindAccount } from "@/app/lib/v2/live/account";
import { LIVE_DESK_OPEN } from "@/app/lib/v2/live-switch";
import { createClient } from "@/utils/supabase/server";

/** The most of one note the reader is sent. The old reader shows the rest. */
const MAX_NOTE = 200_000;

/** How long the vault gets to answer one of these. */
const LIMIT_MS = 15_000;

/** `work`, or `late` once the limit has gone by. The work is not stopped, only not waited for. */
function inTime<T, L>(work: Promise<T>, late: L): Promise<T | L> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<L>((resolve) => {
    timer = setTimeout(() => resolve(late), LIMIT_MS);
  });
  return Promise.race([work, limit]).finally(() => clearTimeout(timer));
}

export async function putThoughtDown(words: unknown, account?: unknown, first?: unknown): Promise<PutDownResult> {
  if (!LIVE_DESK_OPEN) return { ok: false, why: "failed" };
  const text = typeof words === "string" ? words.trim().slice(0, MAX_TEXT) : "";
  if (text === "") return { ok: false, why: "failed" };
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user || (account !== undefined && account !== mindAccount(user.id))) return { ok: false, why: "signed-out" };
  try {
    const result = await inTime(
      captureToBrainFor(
        supabase,
        user.id,
        { title: ideaTitle(text), summary_markdown: text, source: IDEA_SOURCE },
        firstTry(first, Date.now()),
      ),
      null,
    );
    // It may still arrive, so this is not "not saved".
    if (result === null) return { ok: false, why: "late" };
    if (result.ok) return { ok: true, path: result.value.path, at: new Date().toISOString() };
    if (/not connected/.test(result.error)) return { ok: false, why: "not-connected" };
    return { ok: false, why: /permission|rejected|access/i.test(result.error) ? "refused" : "failed" };
  } catch {
    return { ok: false, why: "failed" };
  }
}

export async function openMindNote(asked: unknown): Promise<OpenedNote> {
  if (!LIVE_DESK_OPEN) return { ok: false, why: "failed" };
  if (typeof asked !== "string" || asked.length === 0 || asked.length > MAX_PATH) return { ok: false, why: "missing" };
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, why: "signed-out" };
  try {
    return await inTime(noteOf(supabase, user.id, asked), { ok: false, why: "failed" });
  } catch {
    return { ok: false, why: "failed" };
  }
}

async function noteOf(
  supabase: Awaited<ReturnType<typeof createClient>>,
  userId: string,
  asked: string,
): Promise<OpenedNote> {
  const credentials = await readVaultCredentials(supabase, userId);
  if (credentials === null) return { ok: false, why: "not-connected" };
  const tree = await openVaultTree(credentials, vaultTag(userId));
  const found = findNotePath(tree.paths, asked);
  const markdown = found === null ? null : await tree.read(found.path);
  if (found === null || markdown === null) return { ok: false, why: "missing" };
  const { frontmatter, body } = parseFrontmatter(markdown);
  return {
    ok: true,
    path: found.path,
    moved: found.moved,
    updated: /^\d{4}-\d{2}-\d{2}/.exec(frontmatter.updated ?? "")?.[0] ?? null,
    markdown: rewriteWikilinks(body.slice(0, MAX_NOTE), buildResolver(tree.paths), found.path),
    cut: body.length > MAX_NOTE,
  };
}
