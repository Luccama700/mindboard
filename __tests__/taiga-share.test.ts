// @vitest-environment node
//
// Taiga's care log (log_pet_care / list_pet_care) and the share links behind
// /share/taiga/<token>, run for real against every migration in PGlite. The
// share page is INTERNET-FACING once deployed, so these pin its rules:
//   - a token is random, at least 32 bytes, stored only as a hash;
//   - it reaches exactly one user's pet_care_log for one pet, nothing else;
//   - a revoked token fails exactly like an unknown one;
//   - it is not a credential anywhere else (MCP PAT, OAuth, URC device);
//   - writes are rate-limited per link and a double tap is folded;
//   - the page state carries no names or labels.

import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";

import { applyMigrations, createDatabase } from "../test/migrations/harness.mjs";
import { pgClient } from "./pglite-postgrest";

// The server action and the page take the service client from this factory;
// point it at the PGlite database instead.
const holder: { client: unknown } = { client: null };
vi.mock("@/utils/supabase/service", () => ({ createServiceClient: () => holder.client }));
const redirects: string[] = [];
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    redirects.push(url);
    throw new Error("NEXT_REDIRECT");
  },
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
}));

const session: { userId: string | null } = { userId: null };
vi.mock("@/utils/supabase/server", () => ({
  createClient: async () => ({
    auth: {
      getUser: async () => ({ data: { user: session.userId ? { id: session.userId } : null } }),
    },
  }),
}));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "mindboard.example", "x-forwarded-proto": "https" }),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

import { createTaigaShareLink, revokeTaigaShareLink } from "@/app/actions/pet-share";
import {
  createShareLink,
  DEDUPE_MS,
  generateShareToken,
  hashShareToken,
  listShareLinks,
  looksLikeShareToken,
  MAX_ACTIVE_LINKS,
  RATE_BURST,
  resolveShareToken,
  revokeShareLink,
  shareLogCare,
  sharePageState,
} from "@/app/lib/pets/share";
import { listPetCareFor, logPetCareFor, ownerLabel, PET_CARE_KINDS } from "@/app/lib/pets/care";
import { looksLikePat, resolvePatUserId } from "@/app/lib/mcp/pat";
import { verifyAccessToken } from "@/app/lib/mcp/oauth";
import { looksLikeDeviceToken } from "@/app/lib/urc/device";
import { logTaigaCare } from "@/app/share/taiga/[token]/actions";

vi.setConfig({ testTimeout: 60_000, hookTimeout: 120_000 });

type Db = Awaited<ReturnType<typeof createDatabase>>;

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const ROOT = path.resolve(__dirname, "..");

let db: Db;
let client: SupabaseClient;

beforeAll(async () => {
  db = await createDatabase();
  await applyMigrations(db);
  client = pgClient(db) as unknown as SupabaseClient;
  holder.client = client;
  await db.query(
    `insert into auth.users (id, email, raw_user_meta_data) values
       ($1, 'lucca@example.com', '{"full_name":"Lucca Example"}'),
       ($2, 'other@example.com', '{}')`,
    [A, B],
  );
  await db.query(
    "insert into public.user_settings (user_id, timezone) values ($1, 'America/Vancouver'), ($2, 'Europe/London')",
    [A, B],
  );
});

afterAll(async () => {
  await db?.close();
});

beforeEach(async () => {
  await db.exec("delete from public.pet_care_log; delete from public.pet_share_tokens;");
  redirects.length = 0;
});

async function rows<T>(sql: string, params: unknown[] = []): Promise<T[]> {
  return (await db.query<T>(sql, params)).rows;
}

async function linkFor(userId: string, label = "roommate"): Promise<{ id: string; token: string }> {
  const r = await createShareLink(client, userId, label);
  if (!r.ok) throw new Error(r.error);
  return r.value;
}

// =========================================================================

describe("log_pet_care / list_pet_care (owner side)", () => {
  it("logs one row for the caller, by their first name, and returns today's state", async () => {
    const now = Date.now();
    const r = await logPetCareFor(client, A, { kind: "fed_am" }, now);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.by).toBe("Lucca");
    expect(r.value.kind).toBe("fed_am");
    expect(r.value.today.done).toEqual(["fed_am"]);
    expect(r.value.today.last.fed_am?.by).toBe("Lucca");
    expect(r.value.today.last.litter).toBeNull();
    const [row] = await rows<{ user_id: string; pet: string; share_token_id: string | null }>(
      "select user_id, pet, share_token_id from public.pet_care_log",
    );
    expect(row).toEqual({ user_id: A, pet: "taiga", share_token_id: null });
  });

  it("falls back to 'owner' without a profile name, and never uses the email", async () => {
    expect(await ownerLabel(client, B)).toBe("owner");
    const r = await logPetCareFor(client, B, { kind: "play" });
    expect(r.ok && r.value.by).toBe("owner");
  });

  it("refuses unknown kinds and bad times", async () => {
    for (const raw of [{ kind: "bath" }, {}, { kind: "fed_am", at: "2026-12-17T08:00:00" }]) {
      expect((await logPetCareFor(client, A, raw)).ok, JSON.stringify(raw)).toBe(false);
    }
    const future = new Date(Date.now() + 3_600_000).toISOString();
    expect((await logPetCareFor(client, A, { kind: "water", at: future })).ok).toBe(false);
  });

  it("lists one entry per day with that day's kinds, and days since litter / water", async () => {
    const now = Date.now();
    const day = 86_400_000;
    await logPetCareFor(client, A, { kind: "litter", at: new Date(now - 3 * day).toISOString() }, now);
    await logPetCareFor(client, A, { kind: "water", at: new Date(now - 1 * day).toISOString() }, now);
    await logPetCareFor(client, A, { kind: "fed_pm", at: new Date(now - 1 * day).toISOString() }, now);
    await logPetCareFor(client, A, { kind: "in" }, now);

    const r = await listPetCareFor(client, A, { days: 7 }, now);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.pet).toBe("taiga");
    expect(r.value.days).toHaveLength(7);
    expect(r.value.days[6].kinds).toEqual(["in"]);
    expect(r.value.days[5].kinds).toEqual(["fed_pm", "water"]);
    expect(r.value.days[3].kinds).toEqual(["litter"]);
    expect(r.value.today.days_since).toEqual({ litter: 3, water: 1 });
    expect(r.value.today.done).toEqual(["in"]);
    expect(Object.keys(r.value.today.last)).toEqual([...PET_CARE_KINDS]);

    for (const days of [0, 61]) expect((await listPetCareFor(client, A, { days })).ok).toBe(false);
  });

  it("never shows another user's care rows", async () => {
    await logPetCareFor(client, B, { kind: "litter" });
    const r = await listPetCareFor(client, A, { days: 60 });
    expect(r.ok && r.value.today.last.litter).toBeNull();
    expect(r.ok && r.value.days.every((d) => d.kinds.length === 0)).toBe(true);
  });

  it("lets a signed-in user read only their own care rows and write none (RLS)", async () => {
    await logPetCareFor(client, A, { kind: "water" });
    await logPetCareFor(client, B, { kind: "water" });
    await db.exec("set role authenticated");
    await db.query("select set_config('request.jwt.claim.sub', $1, false)", [A]);
    try {
      const seen = await rows<{ user_id: string }>("select user_id from public.pet_care_log");
      expect(seen.map((r) => r.user_id)).toEqual([A]);
      await expect(
        db.query(
          "insert into public.pet_care_log (user_id, kind, by_label) values ($1, 'water', 'x')",
          [A],
        ),
      ).rejects.toThrow(/row-level security|permission denied/);
      // Share links are service-role only: not even the owner's own row.
      expect(await rows("select * from public.pet_share_tokens")).toEqual([]);
    } finally {
      await db.exec("reset role");
      await db.query("select set_config('request.jwt.claim.sub', '', false)");
    }
  });
});

// =========================================================================

describe("share tokens", () => {
  it("are 32 random bytes, prefixed, and stored only as a SHA-256 hash", async () => {
    const t1 = generateShareToken();
    const t2 = generateShareToken();
    expect(t1).not.toBe(t2);
    expect(t1.startsWith("tgs_")).toBe(true);
    expect(Buffer.from(t1.slice(4), "base64url")).toHaveLength(32);
    expect(looksLikeShareToken(t1)).toBe(true);

    const { id, token } = await linkFor(A);
    const stored = await rows<Record<string, unknown>>(
      "select * from public.pet_share_tokens where id = $1",
      [id],
    );
    expect(stored[0].token_hash).toBe(hashShareToken(token));
    expect(JSON.stringify(stored)).not.toContain(token.slice(4));
  });

  it("refuses malformed tokens before touching the database", async () => {
    const tracked = pgClient(db);
    for (const bad of [undefined, "", "tgs_short", `mbp_${"a".repeat(43)}`, `tgs_${"a".repeat(42)}!`, 42]) {
      expect(await resolveShareToken(tracked as unknown as SupabaseClient, bad)).toBeNull();
    }
    expect(tracked.tables).toEqual([]);
  });

  it("resolve to exactly the owner's link, and a revoked link fails like an unknown one", async () => {
    const { id, token } = await linkFor(A);
    expect(await resolveShareToken(client, token)).toEqual({
      id,
      user_id: A,
      pet: "taiga",
      label: "roommate",
    });
    expect(await resolveShareToken(client, generateShareToken())).toBeNull();

    expect((await revokeShareLink(client, A, id)).ok).toBe(true);
    expect(await resolveShareToken(client, token)).toBeNull();
    expect(await sharePageState(client, token)).toBeNull();
    const write = await shareLogCare(client, token, "fed_am");
    expect(write).toMatchObject({ ok: false, code: "gone" });
    expect(await rows("select * from public.pet_care_log")).toEqual([]);
    // A revoked link cannot be revoked (or un-revoked) again.
    expect((await revokeShareLink(client, A, id)).ok).toBe(false);
  });

  it("can only be listed and revoked by their owner", async () => {
    const { id, token } = await linkFor(A);
    expect(await listShareLinks(client, B)).toEqual([]);
    expect((await listShareLinks(client, A)).map((l) => l.id)).toEqual([id]);
    expect((await listShareLinks(client, A))[0]).not.toHaveProperty("token_hash");
    expect((await revokeShareLink(client, B, id)).ok).toBe(false);
    expect(await resolveShareToken(client, token)).not.toBeNull();
  });

  it(`are capped at ${MAX_ACTIVE_LINKS} live links, and need a 1-40 character label`, async () => {
    for (let i = 0; i < MAX_ACTIVE_LINKS; i += 1) await linkFor(A, `link ${i}`);
    expect((await createShareLink(client, A, "one too many")).ok).toBe(false);
    expect((await createShareLink(client, B, "")).ok).toBe(false);
    expect((await createShareLink(client, B, "x".repeat(41))).ok).toBe(false);
    expect((await createShareLink(client, B, "  ok  ")).ok).toBe(true);
  });

  it("are no credential anywhere else: not a PAT, not an OAuth token, not a URC device token", async () => {
    const token = generateShareToken();
    expect(looksLikePat(token)).toBe(false);
    expect(await resolvePatUserId(token)).toBeNull();
    process.env.MCP_OAUTH_SECRET ??= "test-secret-that-is-long-enough-for-hmac-000000";
    expect(verifyAccessToken(token, "https://example.test/api/mcp/mcp")).toBeNull();
    expect(looksLikeDeviceToken(token)).toBe(false);
  });
});

// =========================================================================

describe("the share page's reads and writes", () => {
  it("shows the owner's state with 'you' / 'someone', and no names or labels", async () => {
    const { token } = await linkFor(A, "Roomie McRoomface");
    await logPetCareFor(client, A, { kind: "fed_am" });
    expect((await shareLogCare(client, token, "fed_pm")).ok).toBe(true);

    const state = await sharePageState(client, token);
    expect(state).not.toBeNull();
    expect(state!.today.last.fed_am?.by).toBe("someone");
    expect(state!.today.last.fed_pm?.by).toBe("you");
    const text = JSON.stringify(state);
    expect(text).not.toContain("Lucca");
    expect(text).not.toContain("Roomie");
    expect(text).not.toContain("@");
  });

  it("writes to the link owner's log with by = the link's label", async () => {
    const { id, token } = await linkFor(A, "roommate");
    const r = await shareLogCare(client, token, "litter");
    expect(r).toEqual({ ok: true, value: "logged" });
    const [row] = await rows<Record<string, unknown>>(
      "select user_id, pet, kind, by_label, share_token_id from public.pet_care_log",
    );
    expect(row).toEqual({
      user_id: A,
      pet: "taiga",
      kind: "litter",
      by_label: "roommate",
      share_token_id: id,
    });
    const [link] = await rows<{ last_used_at: string | null }>(
      "select last_used_at from public.pet_share_tokens where id = $1",
      [id],
    );
    expect(link.last_used_at).not.toBeNull();
    // It is the owner's own log: list_pet_care sees the roommate's row.
    const owner = await listPetCareFor(client, A, {});
    expect(owner.ok && owner.value.today.last.litter?.by).toBe("roommate");
  });

  it("refuses unknown buttons", async () => {
    const { token } = await linkFor(A);
    expect(await shareLogCare(client, token, "fed_cat")).toMatchObject({ ok: false, code: "kind" });
  });

  it(`folds a double tap within ${DEDUPE_MS / 1000}s, and rate-limits a link at ${RATE_BURST.max} writes`, async () => {
    const { token } = await linkFor(A);
    expect(await shareLogCare(client, token, "water")).toEqual({ ok: true, value: "logged" });
    expect(await shareLogCare(client, token, "water")).toEqual({ ok: true, value: "duplicate" });
    expect(await rows("select id from public.pet_care_log")).toHaveLength(1);

    const kinds = ["fed_am", "fed_pm", "in", "litter", "play"] as const;
    // 9 more distinct writes (the dedupe is per kind), backdated past the
    // dedupe window so only the burst cap is in play.
    for (let i = 0; i < RATE_BURST.max - 1; i += 1) {
      await db.query(
        `insert into public.pet_care_log (user_id, kind, by_label, share_token_id, created_at)
         select user_id, $1, 'roommate', id, now() - interval '2 minutes' from public.pet_share_tokens`,
        [kinds[i % kinds.length]],
      );
    }
    expect(await shareLogCare(client, token, "play")).toMatchObject({ ok: false, code: "rate" });
    // The limit is per link: another link of the same owner still works.
    const other = await linkFor(A, "second");
    expect((await shareLogCare(client, other.token, "play")).ok).toBe(true);
  });

  it("one user's link can never read or write another user's log", async () => {
    const a = await linkFor(A, "a-roommate");
    const b = await linkFor(B, "b-roommate");
    await logPetCareFor(client, A, { kind: "fed_am" });

    // B's link sees B's (empty) state, not A's morning feed.
    const bState = await sharePageState(client, b.token);
    expect(bState!.today.last.fed_am).toBeNull();

    // B's link writes land on B, never on A.
    await shareLogCare(client, b.token, "fed_pm");
    const aRows = await rows<{ kind: string }>(
      "select kind from public.pet_care_log where user_id = $1",
      [A],
    );
    expect(aRows.map((r) => r.kind)).toEqual(["fed_am"]);
    expect((await sharePageState(client, a.token))!.today.last.fed_pm).toBeNull();

    // And the database itself refuses a log row naming another user's link.
    await expect(
      db.query(
        "insert into public.pet_care_log (user_id, kind, by_label, share_token_id) values ($1, 'water', 'x', $2)",
        [A, b.id],
      ),
    ).rejects.toThrow(/foreign key/);
  });

  it("the page's server action writes through the token, and redirects only to its own page", async () => {
    const { token } = await linkFor(A);
    const form = new FormData();
    form.set("token", token);
    form.set("kind", "in");
    await expect(logTaigaCare(form)).rejects.toThrow("NEXT_REDIRECT");
    expect(redirects).toEqual([`/share/taiga/${token}?ok=1`]);
    expect(await rows("select id from public.pet_care_log")).toHaveLength(1);

    const bad = new FormData();
    bad.set("token", "//evil.example/");
    bad.set("kind", "in");
    await expect(logTaigaCare(bad)).resolves.toBeUndefined();
    expect(redirects).toHaveLength(1);

    const gone = new FormData();
    gone.set("token", generateShareToken());
    gone.set("kind", "in");
    await expect(logTaigaCare(gone)).rejects.toThrow("NEXT_REDIRECT");
    expect(redirects[1]).toMatch(/\?e=gone$/);
  });
});

// =========================================================================

describe("settings actions (owner side)", () => {
  const form = (fields: Record<string, string>) => {
    const f = new FormData();
    for (const [k, v] of Object.entries(fields)) f.set(k, v);
    return f;
  };

  it("mint a link only for the deployment owner, and show it once", async () => {
    const before = process.env.MINDBOARD_OWNER_USER_ID;
    process.env.MINDBOARD_OWNER_USER_ID = A;
    try {
      session.userId = null;
      expect((await createTaigaShareLink({ error: null }, form({ label: "x" }))).error).toBe(
        "not signed in",
      );
      session.userId = B;
      const refused = await createTaigaShareLink({ error: null }, form({ label: "x" }));
      expect(refused.url).toBeUndefined();
      expect(await rows("select id from public.pet_share_tokens")).toEqual([]);

      session.userId = A;
      const made = await createTaigaShareLink({ error: null }, form({ label: "roommate" }));
      expect(made.error).toBeNull();
      expect(made.url).toMatch(/^https:\/\/mindboard\.example\/share\/taiga\/tgs_[A-Za-z0-9_-]{43}$/);
      const token = made.url!.split("/").pop()!;
      expect((await resolveShareToken(client, token))?.user_id).toBe(A);

      // Another user cannot revoke it; the owner can.
      const [{ id }] = await rows<{ id: string }>("select id from public.pet_share_tokens");
      session.userId = B;
      expect((await revokeTaigaShareLink({ error: null }, form({ id }))).error).not.toBeNull();
      expect(await resolveShareToken(client, token)).not.toBeNull();
      session.userId = A;
      expect((await revokeTaigaShareLink({ error: null }, form({ id }))).error).toBeNull();
      expect(await resolveShareToken(client, token)).toBeNull();
    } finally {
      if (before === undefined) delete process.env.MINDBOARD_OWNER_USER_ID;
      else process.env.MINDBOARD_OWNER_USER_ID = before;
      session.userId = null;
    }
  });
});

// =========================================================================
// Static: what the share surface can reach at all.

function filesUnder(rel: string): string[] {
  const full = path.join(ROOT, rel);
  if (statSync(full).isFile()) return [full];
  return readdirSync(full, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory()
      ? filesUnder(path.join(rel, e.name))
      : /\.(ts|tsx)$/.test(e.name)
        ? [path.join(full, e.name)]
        : [],
  );
}

describe("the share surface, statically", () => {
  const shareFiles = [...filesUnder("app/share"), path.join(ROOT, "app/lib/pets/share.ts")];

  it("touches no table but pet_share_tokens and pet_care_log", () => {
    const tables = new Set<string>();
    for (const file of [...shareFiles, path.join(ROOT, "app/lib/pets/care.ts")]) {
      for (const m of readFileSync(file, "utf8").matchAll(/\.from\(\s*["'`]([a-z_]+)["'`]/g)) {
        tables.add(m[1]);
      }
      expect(readFileSync(file, "utf8")).not.toMatch(/\.rpc\(|\.storage\b/);
    }
    expect([...tables].sort()).toEqual(["pet_care_log", "pet_share_tokens"]);
  });

  it("is the only place a share token is resolved", () => {
    const users: string[] = [];
    for (const file of filesUnder("app")) {
      const src = readFileSync(file, "utf8");
      if (/resolveShareToken\(|hashShareToken\(|\.from\(\s*["'`]pet_share_tokens/.test(src)) {
        users.push(path.relative(ROOT, file));
      }
    }
    expect(users.sort()).toEqual(["app/lib/pets/share.ts"]);
  });

  it("never reads the visitor's session or cookies", () => {
    for (const file of shareFiles) {
      const src = readFileSync(file, "utf8");
      expect(src, path.relative(ROOT, file)).not.toMatch(/utils\/supabase\/server|next\/headers|cookies\(/);
    }
  });

  it("is noindex, no-referrer and no-store", () => {
    const page = readFileSync(path.join(ROOT, "app/share/taiga/[token]/page.tsx"), "utf8");
    expect(page).toMatch(/robots:\s*\{\s*index: false, follow: false/);
    expect(page).toContain('referrer: "no-referrer"');
    const config = readFileSync(path.join(ROOT, "next.config.ts"), "utf8");
    expect(config).toContain('source: "/share/:path*"');
    expect(config).toContain("noindex");
    expect(config).toContain("no-store");
  });
});
