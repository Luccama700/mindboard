// @vitest-environment node
//
// The widget MCP tools, run for real: log_joint / remove_joint / list_joints,
// set_daily_log and list_tasks_brief, against every migration applied to an
// in-memory Postgres (PGlite) and driven through a PostgREST-shaped client
// that runs like the service role (RLS off). Two tenants hold rows in every
// table, so a missing `.eq("user_id", …)` shows up as the other tenant's data.
// RLS for the new table is checked separately, as `authenticated`.

import { readFileSync } from "node:fs";
import path from "node:path";

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";

import { applyMigrations, createDatabase } from "../test/migrations/harness.mjs";
import { pgClient } from "./pglite-postgrest";
import {
  JOINT_DAYS_MAX,
  listJointsFor,
  logJointFor,
  removeJointFor,
  validateAt,
  validateGrams,
} from "@/app/lib/mcp/joints";
import { setDailyLogFor } from "@/app/lib/mcp/daily-log-direct";
import { BRIEF_MAX_ITEMS, listTasksBriefFor } from "@/app/lib/mcp/tasks-brief";
import { dayWindow, isDateKey, shiftKey } from "@/app/lib/mcp/day-window";

vi.setConfig({ testTimeout: 60_000, hookTimeout: 120_000 });

type Db = Awaited<ReturnType<typeof createDatabase>>;

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
// 12:00 in Vancouver on 2026-12-17; already 05:00 on the 18th in Tokyo.
const NOW = Date.parse("2026-12-17T20:00:00Z");
const ZONE_A = "America/Vancouver";
const ZONE_B = "Asia/Tokyo";

let db: Db;
let client: SupabaseClient;

beforeAll(async () => {
  db = await createDatabase();
  await applyMigrations(db);
  client = pgClient(db) as unknown as SupabaseClient;
  await db.query(
    `insert into auth.users (id, raw_user_meta_data) values ($1, '{"full_name":"Lucca Example"}'), ($2, '{}')`,
    [A, B],
  );
  await db.query(
    "insert into public.user_settings (user_id, timezone) values ($1, $2), ($3, $4)",
    [A, ZONE_A, B, ZONE_B],
  );
});

afterAll(async () => {
  await db?.close();
});

async function rows<T>(sql: string, params: unknown[] = []): Promise<T[]> {
  return (await db.query<T>(sql, params)).rows;
}

async function asUser<T>(userId: string | null, fn: () => Promise<T>): Promise<T> {
  await db.exec(userId ? "set role authenticated" : "set role anon");
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [userId ?? ""]);
  try {
    return await fn();
  } finally {
    await db.exec("reset role");
    await db.query("select set_config('request.jwt.claim.sub', '', false)");
  }
}

// =========================================================================
// joints
// =========================================================================

describe("joint validation (pure)", () => {
  it("accepts any positive amount up to 5 g, rounded to 2 decimals", () => {
    expect(validateGrams(0.5)).toEqual({ ok: true, value: 0.5 });
    expect(validateGrams(1.234)).toEqual({ ok: true, value: 1.23 });
    expect(validateGrams(5)).toEqual({ ok: true, value: 5 });
    for (const bad of [0, -1, 5.01, Number.NaN, Infinity, "1", null, undefined, 0.001]) {
      expect(validateGrams(bad).ok, String(bad)).toBe(false);
    }
  });

  it("takes `at` only as an ISO timestamp with an offset, not in the future, not past 400 days", () => {
    expect(validateAt(undefined, NOW)).toEqual({ ok: true, value: NOW });
    expect(validateAt("2026-12-17T11:00:00-08:00", NOW)).toEqual({
      ok: true,
      value: Date.parse("2026-12-17T19:00:00Z"),
    });
    // A naive time would be read in the server's zone: refused.
    expect(validateAt("2026-12-17T11:00:00", NOW).ok).toBe(false);
    expect(validateAt("2026-12-17", NOW).ok).toBe(false);
    expect(validateAt("2026-12-17T21:00:00Z", NOW).ok).toBe(false);
    expect(validateAt("2025-11-01T00:00:00Z", NOW).ok).toBe(false);
    expect(validateAt("not a date T10:00Z", NOW).ok).toBe(false);
  });
});

describe("joints against the migrated schema", () => {
  beforeEach(async () => {
    await db.exec("delete from public.joint_logs");
    // Tenant B's rows, today in A's zone. Every A total must ignore them.
    await db.query(
      `insert into public.joint_logs (user_id, grams, logged_at) values
         ($1, 3.33, '2026-12-17T19:00:00Z'), ($1, 1, '2026-12-17T19:30:00Z')`,
      [B],
    );
  });

  it("log_joint writes one row for the caller and returns today's summary in their zone", async () => {
    const first = await logJointFor(client, A, { grams: 0.5 }, NOW);
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.value.grams).toBe(0.5);
    expect(first.value.at).toBe("2026-12-17T12:00:00-08:00");
    expect(first.value.today).toEqual({ date: "2026-12-17", count: 1, grams: 0.5 });

    const second = await logJointFor(
      client,
      A,
      { grams: 1.5, at: "2026-12-17T09:15:00-08:00" },
      NOW,
    );
    expect(second.ok && second.value.today).toEqual({ date: "2026-12-17", count: 2, grams: 2 });

    const stored = await rows<{ user_id: string; grams: number }>(
      "select user_id, grams::float8 as grams from public.joint_logs where user_id = $1",
      [A],
    );
    expect(stored).toHaveLength(2);
  });

  it("buckets by the user's local day, not the server's UTC day", async () => {
    // 23:30 on the 16th in Vancouver is 07:30 UTC on the 17th.
    await logJointFor(client, A, { grams: 1, at: "2026-12-17T07:30:00Z" }, NOW);
    const r = await listJointsFor(client, A, { days: 2 }, NOW);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.days).toEqual([
      { date: "2026-12-16", count: 1, grams: 1 },
      { date: "2026-12-17", count: 0, grams: 0 },
    ]);
    expect(r.value.today.count).toBe(0);
  });

  it("the database refuses what the validator refuses", async () => {
    for (const grams of [0, -1, 5.5]) {
      await expect(
        db.query("insert into public.joint_logs (user_id, grams) values ($1, $2)", [A, grams]),
      ).rejects.toThrow(/check constraint/);
    }
    const r = await logJointFor(client, A, { grams: 7 }, NOW);
    expect(r.ok).toBe(false);
  });

  it("remove_joint soft-deletes by id, keeps the row, and is refused a second time", async () => {
    const logged = await logJointFor(client, A, { grams: 1 }, NOW);
    if (!logged.ok) throw new Error(logged.error);
    const removed = await removeJointFor(client, A, { id: logged.value.id }, NOW);
    expect(removed.ok && removed.value.removed?.id).toBe(logged.value.id);
    expect(removed.ok && removed.value.today).toEqual({ date: "2026-12-17", count: 0, grams: 0 });

    const [row] = await rows<{ removed_at: string | null }>(
      "select removed_at from public.joint_logs where id = $1",
      [logged.value.id],
    );
    expect(row.removed_at).not.toBeNull();

    const again = await removeJointFor(client, A, { id: logged.value.id }, NOW);
    expect(again.ok).toBe(false);
  });

  it("remove_joint without an id takes today's latest of that size, else today's latest", async () => {
    await logJointFor(client, A, { grams: 0.5, at: "2026-12-17T08:00:00-08:00" }, NOW);
    await logJointFor(client, A, { grams: 1, at: "2026-12-17T09:00:00-08:00" }, NOW);
    await logJointFor(client, A, { grams: 0.5, at: "2026-12-17T10:00:00-08:00" }, NOW);
    // Yesterday's is never a candidate.
    await logJointFor(client, A, { grams: 1.5, at: "2026-12-16T22:00:00-08:00" }, NOW);

    const bySize = await removeJointFor(client, A, { grams: 0.5 }, NOW);
    expect(bySize.ok && bySize.value.removed?.at).toBe("2026-12-17T10:00:00-08:00");

    const latest = await removeJointFor(client, A, {}, NOW);
    expect(latest.ok && latest.value.removed?.grams).toBe(1);

    const none = await removeJointFor(client, A, { grams: 1.5 }, NOW);
    expect(none.ok && none.value.removed).toBeNull();
    expect(none.ok && none.value.today).toEqual({ date: "2026-12-17", count: 1, grams: 0.5 });
  });

  it("list_joints returns one bucket per day, oldest first, with the widget's three sizes", async () => {
    await logJointFor(client, A, { grams: 0.5, at: "2026-12-17T08:00:00-08:00" }, NOW);
    await logJointFor(client, A, { grams: 0.5, at: "2026-12-17T11:00:00-08:00" }, NOW);
    await logJointFor(client, A, { grams: 2.25, at: "2026-12-17T11:30:00-08:00" }, NOW);
    await logJointFor(client, A, { grams: 1, at: "2026-12-10T12:00:00-08:00" }, NOW);
    const gone = await logJointFor(client, A, { grams: 1, at: "2026-12-11T12:00:00-08:00" }, NOW);
    if (!gone.ok) throw new Error(gone.error);
    await removeJointFor(client, A, { id: gone.value.id }, NOW);

    const r = await listJointsFor(client, A, { days: 30 }, NOW);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.days).toHaveLength(30);
    expect(r.value.days[0].date).toBe("2026-11-18");
    expect(r.value.days[29]).toEqual({ date: "2026-12-17", count: 3, grams: 3.25 });
    expect(r.value.days.find((d) => d.date === "2026-12-10")).toEqual({
      date: "2026-12-10",
      count: 1,
      grams: 1,
    });
    // Removed rows are gone from every total.
    expect(r.value.days.find((d) => d.date === "2026-12-11")?.count).toBe(0);
    expect(r.value.today).toEqual({
      date: "2026-12-17",
      count: 3,
      grams: 3.25,
      last_at: "2026-12-17T11:30:00-08:00",
      by_size: { "0.5": 2, "1": 0, "1.5": 0, "2.25": 1 },
    });
  });

  it("list_joints defaults to 30 days and refuses a range outside 1..400", async () => {
    const r = await listJointsFor(client, A, {}, NOW);
    expect(r.ok && r.value.days.length).toBe(30);
    const max = await listJointsFor(client, A, { days: JOINT_DAYS_MAX }, NOW);
    expect(max.ok && max.value.days.length).toBe(400);
    for (const days of [0, 401, 1.5, "7"]) {
      expect((await listJointsFor(client, A, { days }, NOW)).ok, String(days)).toBe(false);
    }
  });

  describe("isolation", () => {
    it("never counts another tenant's rows", async () => {
      const r = await listJointsFor(client, A, { days: 7 }, NOW);
      expect(r.ok && r.value.today.count).toBe(0);
      expect(r.ok && r.value.days.every((d) => d.count === 0)).toBe(true);
      const logged = await logJointFor(client, A, { grams: 0.5 }, NOW);
      expect(logged.ok && logged.value.today.count).toBe(1);
    });

    it("cannot remove another tenant's entry by id, and leaves it live", async () => {
      const [victim] = await rows<{ id: string }>(
        "select id from public.joint_logs where user_id = $1 limit 1",
        [B],
      );
      const r = await removeJointFor(client, A, { id: victim.id }, NOW);
      expect(r.ok).toBe(false);
      const [after] = await rows<{ removed_at: string | null }>(
        "select removed_at from public.joint_logs where id = $1",
        [victim.id],
      );
      expect(after.removed_at).toBeNull();
    });

    it("'today's latest of this size' never reaches another tenant's rows", async () => {
      const r = await removeJointFor(client, A, { grams: 3.33 }, NOW);
      expect(r.ok && r.value.removed).toBeNull();
      const live = await rows<{ n: number }>(
        "select count(*)::int as n from public.joint_logs where user_id = $1 and removed_at is null",
        [B],
      );
      expect(live[0].n).toBe(2);
    });
  });

  describe("RLS for the session role", () => {
    it("lets a signed-in user read only their own rows, and write none", async () => {
      await logJointFor(client, A, { grams: 0.5 }, NOW);
      const seen = await asUser(A, () =>
        rows<{ user_id: string }>("select user_id from public.joint_logs"),
      );
      expect(seen.length).toBe(1);
      expect(seen.every((r) => r.user_id === A)).toBe(true);

      await expect(
        asUser(A, () =>
          db.query("insert into public.joint_logs (user_id, grams) values ($1, 1)", [A]),
        ),
      ).rejects.toThrow(/row-level security|permission denied/);
      const updated = await asUser(A, () =>
        db.query("update public.joint_logs set removed_at = now() where user_id = $1", [A]),
      );
      expect(updated.affectedRows ?? 0).toBe(0);
    });

    it("gives anon nothing at all", async () => {
      await expect(asUser(null, () => rows("select * from public.joint_logs"))).rejects.toThrow(
        /permission denied/,
      );
    });
  });
});

// =========================================================================
// set_daily_log
// =========================================================================

describe("set_daily_log against the migrated schema", () => {
  beforeEach(async () => {
    await db.exec("delete from public.daily_logs");
    await db.query(
      `insert into public.daily_logs (user_id, log_date, mood, energy, sleep_hours, note)
       values ($1, '2026-12-17', 4, 4, 8, 'victim note')`,
      [B],
    );
  });

  it("writes today's row in the user's zone in one call", async () => {
    const r = await setDailyLogFor(client, A, { mood: 3, energy: 2, sleepHours: 7.25 }, NOW);
    expect(r).toEqual({
      ok: true,
      value: { date: "2026-12-17", mood: 3, energy: 2, sleepHours: 7.3 },
    });
  });

  it("overwrites mood and energy; omitted sleep keeps the stored value, null clears it; the note survives", async () => {
    await db.query(
      `insert into public.daily_logs (user_id, log_date, mood, energy, sleep_hours, note)
       values ($1, '2026-12-17', 1, 1, 6.5, 'my note')`,
      [A],
    );
    const kept = await setDailyLogFor(client, A, { mood: 5, energy: 4 }, NOW);
    expect(kept.ok && kept.value).toEqual({ date: "2026-12-17", mood: 5, energy: 4, sleepHours: 6.5 });
    const cleared = await setDailyLogFor(client, A, { mood: 5, energy: 4, sleepHours: null }, NOW);
    expect(cleared.ok && cleared.value.sleepHours).toBeNull();
    const [row] = await rows<{ note: string; n: number }>(
      "select note, (select count(*)::int from public.daily_logs where user_id = $1) as n from public.daily_logs where user_id = $1",
      [A],
    );
    expect(row).toEqual({ note: "my note", n: 1 });
  });

  it("backfills a past date, and refuses the future, past 365 days, and bad scores", async () => {
    const past = await setDailyLogFor(client, A, { mood: 2, energy: 2, date: "2026-12-01" }, NOW);
    expect(past.ok && past.value.date).toBe("2026-12-01");
    // 2026-12-18 is already "today" in Tokyo, but not for this Vancouver user.
    expect((await setDailyLogFor(client, A, { mood: 2, energy: 2, date: "2026-12-18" }, NOW)).ok).toBe(false);
    expect((await setDailyLogFor(client, A, { mood: 2, energy: 2, date: "2025-12-01" }, NOW)).ok).toBe(false);
    expect((await setDailyLogFor(client, A, { mood: 2, energy: 2, date: "2026-02-30" }, NOW)).ok).toBe(false);
    for (const bad of [{ mood: 0, energy: 3 }, { mood: 6, energy: 3 }, { mood: 3, energy: 2.5 }, { mood: 3 }]) {
      expect((await setDailyLogFor(client, A, bad, NOW)).ok, JSON.stringify(bad)).toBe(false);
    }
    expect((await setDailyLogFor(client, A, { mood: 3, energy: 3, sleepHours: 25 }, NOW)).ok).toBe(false);
  });

  it("never touches another tenant's row for the same day", async () => {
    await setDailyLogFor(client, A, { mood: 1, energy: 1, sleepHours: null }, NOW);
    const [victim] = await rows<{ mood: number; energy: number; sleep_hours: number; note: string }>(
      "select mood, energy, sleep_hours::float8 as sleep_hours, note from public.daily_logs where user_id = $1",
      [B],
    );
    expect(victim).toEqual({ mood: 4, energy: 4, sleep_hours: 8, note: "victim note" });
  });
});

// =========================================================================
// list_tasks_brief
// =========================================================================

describe("list_tasks_brief against the migrated schema", () => {
  const today = "2026-12-17";
  let groupA = "";

  beforeEach(async () => {
    await db.exec("delete from public.tasks; delete from public.groups;");
    groupA = (
      await rows<{ id: string }>(
        `insert into public.groups (user_id, name, type, color) values ($1, 'school', 'course', '#123456') returning id`,
        [A],
      )
    )[0].id;
    const groupB = (
      await rows<{ id: string }>(
        `insert into public.groups (user_id, name, type, color) values ($1, 'victim-group', 'work', '#654321') returning id`,
        [B],
      )
    )[0].id;
    const notes = "x".repeat(5000);
    const task = (user: string, title: string, due: string | null, extra: Record<string, unknown> = {}) =>
      db.query(
        `insert into public.tasks (user_id, title, due_date, status, priority, notes, group_id)
         values ($1, $2, $3, $4, $5, $6, $7)`,
        [user, title, due, extra.status ?? "todo", extra.priority ?? "med", notes, extra.group ?? null],
      );
    await task(A, "overdue one", shiftKey(today, -3));
    await task(A, "overdue two", shiftKey(today, -1), { status: "doing" });
    await task(A, "today low", today, { priority: "low" });
    await task(A, "today high", today, { priority: "high", group: groupA });
    await task(A, "in a week", shiftKey(today, 7), { status: "doing" });
    await task(A, "too far", shiftKey(today, 14));
    await task(A, "no date", null);
    await task(A, "done already", today, { status: "done" });
    await task(A, "missed", today, { status: "missed" });
    // The victim's tasks: due today, overdue, undated, in a group.
    await task(B, "victim today", today, { group: groupB });
    await task(B, "victim overdue", shiftKey(today, -2));
    await task(B, "victim undated", null);
  });

  it("returns open tasks due from today through the window, five fields each, no notes", async () => {
    const r = await listTasksBriefFor(client, A, {}, NOW);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value).toMatchObject({ today, days: 14, overdue: 2, undated: 1, truncated: false });
    expect(r.value.items.map((t) => t.title)).toEqual(["today high", "today low", "in a week"]);
    for (const item of r.value.items) {
      expect(Object.keys(item).sort()).toEqual(["due_date", "group_name", "id", "priority", "title"]);
    }
    expect(r.value.items[0].group_name).toBe("school");
    expect(r.value.items[1].group_name).toBeNull();
    expect(JSON.stringify(r.value).length).toBeLessThan(1000);
  });

  it("narrows by status and by days", async () => {
    const doing = await listTasksBriefFor(client, A, { status: "doing" }, NOW);
    expect(doing.ok && doing.value.items.map((t) => t.title)).toEqual(["in a week"]);
    expect(doing.ok && doing.value.overdue).toBe(1);
    const one = await listTasksBriefFor(client, A, { days: 1 }, NOW);
    expect(one.ok && one.value.items.map((t) => t.title)).toEqual(["today high", "today low"]);
    const wide = await listTasksBriefFor(client, A, { days: 15 }, NOW);
    expect(wide.ok && wide.value.items.map((t) => t.title)).toContain("too far");
    for (const bad of [{ status: "done" }, { days: 0 }, { days: 61 }]) {
      expect((await listTasksBriefFor(client, A, bad, NOW)).ok, JSON.stringify(bad)).toBe(false);
    }
  });

  it(`caps the list at ${BRIEF_MAX_ITEMS} and says so`, async () => {
    for (let i = 0; i < BRIEF_MAX_ITEMS + 5; i += 1) {
      await db.query(
        "insert into public.tasks (user_id, title, due_date) values ($1, $2, $3)",
        [A, `bulk ${i}`, shiftKey(today, 2)],
      );
    }
    const r = await listTasksBriefFor(client, A, {}, NOW);
    expect(r.ok && r.value.items.length).toBe(BRIEF_MAX_ITEMS);
    expect(r.ok && r.value.truncated).toBe(true);
  });

  it("never returns or counts another tenant's tasks or group names", async () => {
    const r = await listTasksBriefFor(client, A, { days: 60 }, NOW);
    const text = JSON.stringify(r);
    expect(text).not.toContain("victim");
    expect(r.ok && r.value.overdue).toBe(2);
    expect(r.ok && r.value.undated).toBe(1);
    // And the same call for B sees only B's, in B's zone: it is already the
    // 18th in Tokyo, so B's "today" task from the 17th is overdue there.
    const b = await listTasksBriefFor(client, B, { days: 60 }, NOW);
    expect(b.ok && b.value).toMatchObject({ today: "2026-12-18", overdue: 2, undated: 1, items: [] });
    const bLater = await listTasksBriefFor(client, B, { days: 60 }, NOW - 12 * 3_600_000);
    expect(bLater.ok && bLater.value.items.map((t) => [t.title, t.group_name])).toEqual([
      ["victim today", "victim-group"],
    ]);
  });
});

// =========================================================================
// day-window helpers and the route's registrations
// =========================================================================

describe("day-window helpers", () => {
  it("validates real calendar dates and shifts across months and years", () => {
    expect(isDateKey("2026-12-31")).toBe(true);
    expect(isDateKey("2026-02-29")).toBe(false);
    expect(isDateKey("2026-1-01")).toBe(false);
    expect(shiftKey("2026-12-31", 1)).toBe("2027-01-01");
    expect(shiftKey("2026-03-01", -1)).toBe("2026-02-28");
  });

  it("spans exactly the user's local days", () => {
    const w = dayWindow(2, ZONE_A, NOW);
    expect(w.keys).toEqual(["2026-12-16", "2026-12-17"]);
    expect(new Date(w.startMs).toISOString()).toBe("2026-12-16T08:00:00.000Z");
    expect(new Date(w.endMs).toISOString()).toBe("2026-12-18T08:00:00.000Z");
  });
});

describe("MCP route registrations", () => {
  const src = readFileSync(
    path.resolve(__dirname, "../app/api/mcp/[transport]/route.ts"),
    "utf8",
  );
  const block = (name: string) => {
    const start = src.indexOf(`registerTool(\n      "${name}"`);
    expect(start, `${name} is registered`).toBeGreaterThan(-1);
    const end = src.indexOf("registerTool(", start + 20);
    return src.slice(start, end === -1 ? undefined : end);
  };

  it.each(["list_joints", "list_tasks_brief", "list_pet_care"])("%s is marked readOnlyHint: true", (name) => {
    expect(block(name)).toMatch(/annotations:\s*\{\s*readOnlyHint: true/);
  });

  it.each(["log_joint", "remove_joint", "set_daily_log", "log_pet_care"])(
    "%s is a single-call write marked readOnlyHint: false, destructiveHint: false",
    (name) => {
      const b = block(name);
      expect(b).toMatch(/readOnlyHint: false, destructiveHint: false/);
      // Direct write: it never routes through a proposal.
      expect(b).not.toMatch(/propose[A-Z]/);
    },
  );

  it.each(["log_joint", "remove_joint", "list_joints", "set_daily_log", "list_tasks_brief", "log_pet_care", "list_pet_care"])(
    "%s resolves the caller with uid(extra)",
    (name) => {
      expect(block(name)).toContain("uid(extra)");
    },
  );
});
