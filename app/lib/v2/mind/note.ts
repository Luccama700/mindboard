// One note opened from the board, and one thought put down: the shapes the
// server answers with, and the two small questions about paths. Pure.

/** Why a note did not open, or a thought was not saved. */
export type VaultWhy = "signed-out" | "not-connected" | "failed";

export type OpenedNote =
  | {
      ok: true;
      /** Where the note is now. */
      path: string;
      /** True when that is not where it was asked for. */
      moved: boolean;
      updated: string | null;
      /** The note without its frontmatter, its [[links]] made into /brain/note links. */
      markdown: string;
      /** True when the note is longer than what was sent. */
      cut: boolean;
    }
  | { ok: false; why: VaultWhy | "missing" };

export type PutDownResult =
  | { ok: true; path: string; at: string }
  /**
   * "refused": the vault's key may read and not write, or no longer works.
   * "late": the vault did not answer in time, so nobody knows whether it was saved.
   */
  | { ok: false; why: VaultWhy | "refused" | "late" };

const DAY_MS = 86_400_000;

/**
 * When a thought was first put down, from what a browser says. Every try says
 * the same, so every try gives the note the same name. A time ahead of the
 * server's, or more than a day old, is a wrong clock or none: then it is now.
 */
export function firstTry(said: unknown, now: number): Date {
  const at = typeof said === "string" ? Date.parse(said) : Number.NaN;
  return new Date(at <= now + 60_000 && at > now - DAY_MS ? at : now);
}

const nameOf = (path: string) => (path.split("/").pop() ?? path).toLowerCase();

/**
 * Where a note is: at its path, or, when it is not there any more, at the one
 * place in the vault that has a note of the same file name. Two such places are
 * no answer.
 */
export function findNotePath(paths: readonly string[], asked: string): { path: string; moved: boolean } | null {
  if (paths.includes(asked)) return { path: asked, moved: false };
  const same = paths.filter((path) => path.toLowerCase() === asked.toLowerCase());
  if (same.length === 1) return { path: same[0], moved: false };
  const named = paths.filter((path) => nameOf(path) === nameOf(asked));
  return named.length === 1 ? { path: named[0], moved: true } : null;
}

const NOTE_LINK = "/brain/note/";

/** The vault path a /brain/note link names, or null for any other link. */
export function pathOfLink(href: string | undefined): string | null {
  if (href === undefined || !href.startsWith(NOTE_LINK)) return null;
  try {
    return `${href.slice(NOTE_LINK.length).split("/").map(decodeURIComponent).join("/")}.md`;
  } catch {
    return null;
  }
}
