// Pure logic for the capture_to_brain tool: input validation, filename
// sanitization, America/Vancouver stamping, frontmatter assembly, and the
// create-only GitHub Contents write with collision retry. No server imports
// (mirrors validate.ts) so it unit-tests directly; fetch is injectable. The
// server glue that resolves the owner + vault credentials lives in ./brain.ts.

import type { Result } from "./validate";

export const CAPTURE_TITLE_MAX = 80;
export const CAPTURE_SUMMARY_MAX = 20_000;
export const CAPTURE_MAX_ATTEMPTS = 10;

// Mirrors VaultNotConfiguredError ("vault not connected") with the fix hint.
export const VAULT_NOT_CONFIGURED_MESSAGE =
  "vault not connected; set it up in /settings";

export type CaptureInput = {
  title: string;
  summary: string;
  source: string;
  topics: string[];
};

// Structurally identical to VaultCredentials in app/lib/brain/vault.ts; local
// so this module stays free of server-only imports.
export type VaultWriteCredentials = {
  repo: string;
  branch: string;
  token: string;
};

export function validateCapture(raw: {
  title?: unknown;
  summary_markdown?: unknown;
  source?: unknown;
  topics?: unknown;
}): Result<CaptureInput> {
  const title = typeof raw.title === "string" ? raw.title.trim() : "";
  if (!title) return { ok: false, error: "title is required" };
  if (title.length > CAPTURE_TITLE_MAX) {
    return {
      ok: false,
      error: `title must be at most ${CAPTURE_TITLE_MAX} characters (got ${title.length})`,
    };
  }

  const summary =
    typeof raw.summary_markdown === "string" ? raw.summary_markdown.trim() : "";
  if (!summary) return { ok: false, error: "summary_markdown is required" };
  if (summary.length > CAPTURE_SUMMARY_MAX) {
    return {
      ok: false,
      error: `summary_markdown must be at most ${CAPTURE_SUMMARY_MAX} characters (got ${summary.length})`,
    };
  }

  const source = typeof raw.source === "string" ? raw.source.trim() : "";
  if (!source) return { ok: false, error: "source is required" };

  let topics: string[] = [];
  if (raw.topics != null) {
    if (
      !Array.isArray(raw.topics) ||
      raw.topics.some((topic) => typeof topic !== "string")
    ) {
      return { ok: false, error: "topics must be an array of strings" };
    }
    topics = (raw.topics as string[])
      .map((topic) => topic.trim())
      .filter(Boolean);
  }

  return { ok: true, value: { title, summary, source, topics } };
}

// A ".." path segment anywhere in the raw title (before separators are
// stripped) is treated as a traversal attempt and rejected outright; plain
// ellipses ("wait...") are fine because their dots don't form a segment.
const TRAVERSAL_RE = /(^|[\\/])\.\.(?=[\\/]|$)/;

export function sanitizeCaptureTitle(title: string): Result<string> {
  if (TRAVERSAL_RE.test(title)) {
    return { ok: false, error: "title must not contain path traversal" };
  }
  const cleaned = title
    .replace(/[\\/]/g, " ")
    // NTFS rejects these in file names, so a committed note carrying one breaks
    // the Windows clone of the vault (and reel/capture titles are attacker-chosen).
    .replace(/[:*?"<>|]/g, " ")
    .replace(/[\x00-\x1f\x7f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    // A leading dot would make the note a hidden file the vault reader skips.
    .replace(/^\.+/, "")
    // Windows silently drops trailing dots and spaces, so two notes could map
    // to one file on disk.
    .replace(/[.\s]+$/, "");
  if (!cleaned) {
    return { ok: false, error: "title has no filename-safe characters" };
  }
  // A path segment named after a Windows device (CON, NUL, COM1, ...) can't be
  // checked out on Windows at all; course names become folder names verbatim.
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i.test(cleaned)) {
    return { ok: true, value: `${cleaned}_` };
  }
  return { ok: true, value: cleaned };
}

export type CaptureStamp = {
  dateKey: string; // YYYY-MM-DD
  timeKey: string; // HHmm
  created: string; // YYYY-MM-DD HH:mm
};

// Stamp in the note owner's own zone (user_settings.timezone, resolved by
// userTimeZone). null = no stored zone, which stamps in UTC rather than in
// whichever zone the deployment's owner happens to live in.
export function zonedStamp(now: Date, timeZone: string | null): CaptureStamp {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: timeZone ?? "UTC",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  const parts: Record<string, string> = {};
  for (const part of formatter.formatToParts(now)) parts[part.type] = part.value;
  const dateKey = `${parts.year}-${parts.month}-${parts.day}`;
  return {
    dateKey,
    timeKey: `${parts.hour}${parts.minute}`,
    created: `${dateKey} ${parts.hour}:${parts.minute}`,
  };
}

export function captureFilePath(
  stamp: CaptureStamp,
  safeTitle: string,
  attempt: number,
): string {
  const suffix = attempt > 1 ? ` -${attempt}` : "";
  return `Inbox/${stamp.dateKey} ${stamp.timeKey} ${safeTitle}${suffix}.md`;
}

export function yamlQuote(value: string): string {
  return `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

export function buildCaptureDocument(
  input: CaptureInput,
  created: string,
): string {
  const lines = [
    "---",
    "type: capture",
    `created: ${created}`,
    `source: ${yamlQuote(input.source)}`,
  ];
  if (input.topics.length > 0) {
    lines.push(`topics: [${input.topics.map(yamlQuote).join(", ")}]`);
  }
  lines.push("---", "", input.summary, "");
  return lines.join("\n");
}

function encodeGitHubPath(path: string): string {
  return path.split("/").map(encodeURIComponent).join("/");
}

export type CaptureOutcome = { path: string; message: string };

// `resendable` below is for a note that may be sent twice, because the answer to
// a try can be lost with nobody knowing whether it landed. Every try must bring
// the same name and the same words. Then a try that finds its name taken by
// exactly those words has found the other one, and answers with it instead of
// writing " -2". That goes for the first try too: a retry can overtake it.

/** What the note at a path says, or null when there is none. Throws when GitHub does not tell. */
async function vaultFileText(
  credentials: VaultWriteCredentials,
  path: string,
  fetchImpl: typeof fetch,
): Promise<string | null> {
  const response = await fetchImpl(
    `https://api.github.com/repos/${credentials.repo}/contents/${encodeGitHubPath(path)}?ref=${encodeURIComponent(credentials.branch)}`,
    {
      headers: {
        Authorization: `Bearer ${credentials.token}`,
        "X-GitHub-Api-Version": "2022-11-28",
        Accept: "application/vnd.github.raw+json",
      },
      cache: "no-store",
    },
  );
  if (response.status === 404) return null;
  if (!response.ok) throw new Error("the note could not be read");
  return response.text();
}

// Generic create-only vault write with collision retry, shared by
// capture_to_brain (Inbox/) and the course-source writer (Courses/). The
// payload never carries a `sha`, so GitHub can only ever create the path —
// never update it. An existing path comes back 422 (409 on a ref race) and we
// retry with the caller's next " -N" suffixed path.
export async function createVaultFileWithRetry(
  credentials: VaultWriteCredentials,
  pathForAttempt: (attempt: number) => string,
  content: string,
  commitMessage: string,
  fetchImpl: typeof fetch = fetch,
  resendable = false,
): Promise<Result<{ path: string }>> {
  return createVaultBase64FileWithRetry(
    credentials,
    pathForAttempt,
    Buffer.from(content, "utf8").toString("base64"),
    commitMessage,
    fetchImpl,
    resendable,
  );
}

// Same create-only write, but the content is already base64 — the binary
// attachment path for /api/capture share-sheet files.
export async function createVaultBase64FileWithRetry(
  credentials: VaultWriteCredentials,
  pathForAttempt: (attempt: number) => string,
  contentBase64: string,
  commitMessage: string,
  fetchImpl: typeof fetch = fetch,
  resendable = false,
): Promise<Result<{ path: string }>> {
  let races = 0;
  const payload = {
    message: commitMessage,
    content: contentBase64,
    // No committer override: GitHub attributes the commit to the owner of the
    // vault token (the user), matching their normal commits.
    branch: credentials.branch,
  };

  for (let attempt = 1; attempt <= CAPTURE_MAX_ATTEMPTS; attempt++) {
    const path = pathForAttempt(attempt);
    let response: Response;
    try {
      response = await fetchImpl(
        `https://api.github.com/repos/${credentials.repo}/contents/${encodeGitHubPath(path)}`,
        {
          method: "PUT",
          headers: {
            Authorization: `Bearer ${credentials.token}`,
            "X-GitHub-Api-Version": "2022-11-28",
            Accept: "application/vnd.github+json",
            "Content-Type": "application/json",
          },
          body: JSON.stringify(payload),
        },
      );
    } catch {
      return { ok: false, error: "could not reach GitHub" };
    }

    if (response.ok) return { ok: true, value: { path } };
    if (resendable && response.status === 409) {
      // A race for the branch, not a taken name: stepping on would give the
      // same note another name than its other try has.
      races += 1;
      if (races >= CAPTURE_MAX_ATTEMPTS) return { ok: false, error: "the vault is busy" };
      attempt -= 1;
      continue;
    }
    if (resendable && response.status === 422) {
      try {
        const there = await vaultFileText(credentials, path, fetchImpl);
        if (there !== null && Buffer.from(there, "utf8").toString("base64") === contentBase64) {
          return { ok: true, value: { path } };
        }
      } catch {
        // Not known, so nothing is written: a save can be tried once more, and
        // a second copy cannot be taken back from here.
        return { ok: false, error: "could not reach GitHub" };
      }
    }
    if (response.status === 409 || response.status === 422) continue;
    if (response.status === 401) {
      return { ok: false, error: "vault token was rejected by GitHub" };
    }
    if (response.status === 403) {
      return {
        ok: false,
        error: "vault token lacks Contents write permission on that repo",
      };
    }
    if (response.status === 404) {
      return {
        ok: false,
        error:
          "vault repo or branch not found (or the token lacks Contents write access)",
      };
    }
    return { ok: false, error: `vault write failed (${response.status})` };
  }

  return {
    ok: false,
    error: "could not find a free filename for this capture (too many collisions)",
  };
}

async function createCaptureFile(
  credentials: VaultWriteCredentials,
  input: CaptureInput,
  safeTitle: string,
  now: Date,
  timeZone: string | null,
  fetchImpl: typeof fetch,
  resendable = false,
): Promise<Result<CaptureOutcome>> {
  const stamp = zonedStamp(now, timeZone);
  const written = await createVaultFileWithRetry(
    credentials,
    (attempt) => captureFilePath(stamp, safeTitle, attempt),
    buildCaptureDocument(input, stamp.created),
    `Capture: ${input.title} (via MCP)`,
    fetchImpl,
    resendable,
  );
  if (!written.ok) return written;
  return {
    ok: true,
    value: {
      path: written.value.path,
      message: `Captured "${input.title}" to ${written.value.path} for review.`,
    },
  };
}

export async function runCapture(
  credentials: VaultWriteCredentials | null,
  raw: unknown,
  now: Date,
  timeZone: string | null,
  fetchImpl: typeof fetch = fetch,
  resendable = false,
): Promise<Result<CaptureOutcome>> {
  if (!credentials) return { ok: false, error: VAULT_NOT_CONFIGURED_MESSAGE };

  const parsed = validateCapture((raw ?? {}) as Record<string, unknown>);
  if (!parsed.ok) return parsed;

  const safeTitle = sanitizeCaptureTitle(parsed.value.title);
  if (!safeTitle.ok) return safeTitle;

  return createCaptureFile(credentials, parsed.value, safeTitle.value, now, timeZone, fetchImpl, resendable);
}
