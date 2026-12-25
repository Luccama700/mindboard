// tasks_snapshot must count every OPEN task, however many closed ones exist.
//
// getTasksSnapshot used listTasks(userId, {}): all statuses, ordered by
// due_date ascending, .limit(200). Once an account has 200+ closed tasks with
// due dates older than its oldest open one, the 200-row window is all closed
// rows and every count reads 0.
import { describe, expect, test, vi } from "vitest";

type Row = Record<string, unknown>;
const mocks = vi.hoisted(() => ({
  tables: {} as Record<string, Row[]>,
  failing: null as string | null,
  // Only the read that filters on this column fails.
  failingColumn: null as string | null,
  // PostgREST hands back at most this many rows, whatever the query asks for.
  maxRows: 1000,
}));

function builder(table: string) {
  const filters: ((r: Row) => boolean)[] = [];
  const orders: { key: string; asc: boolean }[] = [];
  let limitN: number | null = null;
  let head = false;
  const columns = new Set<string>();
  const run = () => {
    if (mocks.failing === table && (!mocks.failingColumn || columns.has(mocks.failingColumn))) return { data: null, count: null, error: { message: "timeout" } };
    let rows = (mocks.tables[table] ?? []).filter((r) => filters.every((f) => f(r)));
    rows = [...rows].sort((a, b) => {
      for (const { key, asc } of orders) {
        const av = a[key] as string | null;
        const bv = b[key] as string | null;
        if (av === bv) continue;
        if (av == null) return 1; // nulls last
        if (bv == null) return -1;
        return (av < bv ? -1 : 1) * (asc ? 1 : -1);
      }
      return 0;
    });
    if (limitN != null) rows = rows.slice(0, limitN);
    if (head) return { data: null, count: rows.length, error: null };
    return { data: rows.slice(0, mocks.maxRows), error: null };
  };
  const q: Record<string, unknown> = {
    select: (_c: string, opts?: { head?: boolean }) => ((head = !!opts?.head), q),
    eq: (k: string, v: unknown) => (filters.push((r) => r[k] === v), q),
    neq: (k: string, v: unknown) => (filters.push((r) => r[k] !== v), q),
    is: (k: string, v: unknown) => (filters.push((r) => (r[k] ?? null) === v), q),
    in: (k: string, vs: unknown[]) => (filters.push((r) => vs.includes(r[k])), q),
    not: (k: string, op: string, v: string) => {
      if (op !== "in") throw new Error(`fake: not.${op}`);
      const vs = v.replace(/[()]/g, "").split(",");
      filters.push((r) => !vs.includes(String(r[k])));
      return q;
    },
    gte: (k: string, v: string) => (columns.add(k), filters.push((r) => r[k] != null && String(r[k]) >= v), q),
    lte: (k: string, v: string) => (columns.add(k), filters.push((r) => r[k] != null && String(r[k]) <= v), q),
    order: (key: string, o?: { ascending?: boolean }) => (orders.push({ key, asc: o?.ascending !== false }), q),
    limit: (n: number) => ((limitN = n), q),
    maybeSingle: async () => ({ data: run().data?.[0] ?? null, error: null }),
    then: (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) =>
      Promise.resolve(run()).then(res, rej),
  };
  return q;
}

vi.mock("@/utils/supabase/service", () => ({
  createServiceClient: () => ({ from: (t: string) => builder(t) }),
}));

import { getTasksSnapshot } from "@/app/lib/mcp/reads";

const USER = "00000000-0000-0000-0000-000000000001";

function key(daysFromToday: number): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + daysFromToday);
  return d.toISOString().slice(0, 10);
}

describe("tasks_snapshot", () => {
  test("counts open overdue tasks even behind 200+ older closed tasks", async () => {
    const closed = Array.from({ length: 250 }, (_, i) => ({
      id: `c${i}`, user_id: USER, status: i % 5 ? "done" : "missed",
      due_date: key(-400 + i), created_at: "2026-01-01", group_id: null, groups: null,
    }));
    const open = [
      { id: "o1", user_id: USER, status: "todo", due_date: key(-3), created_at: "2026-01-02", group_id: null, groups: null },
      { id: "o2", user_id: USER, status: "doing", due_date: key(-1), created_at: "2026-01-02", group_id: null, groups: null },
      { id: "o3", user_id: USER, status: "todo", due_date: key(0), created_at: "2026-01-02", group_id: null, groups: null },
      { id: "o4", user_id: USER, status: "todo", due_date: key(2), created_at: "2026-01-02", group_id: null, groups: null },
    ];
    mocks.tables = { tasks: [...closed, ...open], user_settings: [{ user_id: USER, timezone: "UTC" }] };

    const snap = await getTasksSnapshot(USER);
    expect(snap).toMatchObject({ overdue: 2, dueToday: 1, dueSoon: 1 });
  });

  test("a failed task read is an error, not zero overdue", async () => {
    mocks.tables = { user_settings: [{ user_id: USER, timezone: "UTC" }] };
    mocks.failing = "tasks";
    try {
      await expect(getTasksSnapshot(USER)).rejects.toThrow("could not read tasks: timeout");
    } finally {
      mocks.failing = null;
    }
  });

  test.each(["completed_at", "missed_at"])("a failed weekly count (%s) is an error, not zero", async (column) => {
    mocks.tables = { user_settings: [{ user_id: USER, timezone: "UTC" }] };
    mocks.failing = "tasks";
    mocks.failingColumn = column;
    try {
      await expect(getTasksSnapshot(USER)).rejects.toThrow("could not read tasks: timeout");
    } finally {
      mocks.failing = null;
      mocks.failingColumn = null;
    }
  });

  test("a pile of undated and far-off tasks can't push an overdue one past the row limit", async () => {
    const row = (id: string, due_date: string | null) => ({ id, user_id: USER, status: "todo", due_date });
    mocks.tables = {
      tasks: [
        ...Array.from({ length: 600 }, (_, i) => row(`u${i}`, null)),
        ...Array.from({ length: 600 }, (_, i) => row(`f${i}`, key(30 + i))),
        row("late", key(-2)),
        row("week", key(7)),
        row("after", key(8)),
      ],
      user_settings: [{ user_id: USER, timezone: "UTC" }],
    };
    expect(await getTasksSnapshot(USER)).toMatchObject({ overdue: 1, dueToday: 0, dueSoon: 1 });
  });
});
