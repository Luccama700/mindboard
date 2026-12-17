import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createServiceClient } from "@/utils/supabase/service";
import { userTimeZone } from "./config";
import { shiftKey, todayIn } from "./day-window";
import type { Result } from "./validate";

// list_tasks_brief: a small, read-only task list for the iPhone widget.
//
// list_tasks returns every task with its full Markdown notes (about 165 KB on
// a real account), far past what a widget should pull. This returns only the
// five fields a row needs, never notes, at most 60 items: the open tasks due
// from today through the next `days` days, plus how many are overdue (as a
// count, not as items) and how many have no due date.

export const BRIEF_MAX_ITEMS = 60;
export const BRIEF_DAYS_DEFAULT = 14;
export const BRIEF_DAYS_MAX = 60;
const OPEN_STATUSES = ["todo", "doing"] as const;
type OpenStatus = (typeof OPEN_STATUSES)[number];

export type BriefTask = {
  id: string;
  title: string;
  due_date: string;
  group_name: string | null;
  priority: "low" | "med" | "high";
};

export type TasksBrief = {
  today: string;
  days: number;
  overdue: number;
  undated: number;
  items: BriefTask[];
  truncated: boolean;
};

const PRIORITY_RANK: Record<string, number> = { high: 0, med: 1, low: 2 };

export function validateTasksBrief(raw: {
  status?: unknown;
  days?: unknown;
}): Result<{ statuses: OpenStatus[]; days: number }> {
  let statuses: OpenStatus[] = [...OPEN_STATUSES];
  if (raw.status !== undefined && raw.status !== null) {
    if (!OPEN_STATUSES.includes(raw.status as OpenStatus)) {
      return { ok: false, error: "status must be 'todo' or 'doing' (this list holds open tasks only)" };
    }
    statuses = [raw.status as OpenStatus];
  }
  let days = BRIEF_DAYS_DEFAULT;
  if (raw.days !== undefined && raw.days !== null) {
    if (
      typeof raw.days !== "number" ||
      !Number.isInteger(raw.days) ||
      raw.days < 1 ||
      raw.days > BRIEF_DAYS_MAX
    ) {
      return { ok: false, error: `days must be a whole number from 1 to ${BRIEF_DAYS_MAX}` };
    }
    days = raw.days;
  }
  return { ok: true, value: { statuses, days } };
}

export async function listTasksBriefFor(
  supabase: SupabaseClient,
  userId: string,
  raw: { status?: unknown; days?: unknown },
  nowMs: number = Date.now(),
): Promise<Result<TasksBrief>> {
  const parsed = validateTasksBrief(raw);
  if (!parsed.ok) return parsed;
  const { statuses, days } = parsed.value;

  const today = todayIn(await userTimeZone(supabase, userId), nowMs);
  const last = shiftKey(today, days - 1);

  const [itemsRes, overdueRes, undatedRes] = await Promise.all([
    supabase
      .from("tasks")
      .select("id, title, due_date, priority, group_id")
      .eq("user_id", userId)
      .in("status", statuses)
      .gte("due_date", today)
      .lte("due_date", last)
      .order("due_date", { ascending: true })
      .order("created_at", { ascending: true })
      .limit(BRIEF_MAX_ITEMS + 1),
    supabase
      .from("tasks")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId)
      .in("status", statuses)
      .lt("due_date", today),
    supabase
      .from("tasks")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId)
      .in("status", statuses)
      .is("due_date", null),
  ]);
  for (const r of [itemsRes, overdueRes, undatedRes]) {
    if (r.error) return { ok: false, error: r.error.message };
  }

  type Row = {
    id: string;
    title: string;
    due_date: string;
    priority: BriefTask["priority"];
    group_id: string | null;
  };
  const rows = (itemsRes.data ?? []) as Row[];
  const truncated = rows.length > BRIEF_MAX_ITEMS;
  const kept = rows.slice(0, BRIEF_MAX_ITEMS);

  // Group names in a second, equally scoped query rather than an embed, so the
  // name can only ever come from the caller's own groups.
  const groupIds = [...new Set(kept.map((r) => r.group_id).filter((g): g is string => !!g))];
  const names = new Map<string, string>();
  if (groupIds.length > 0) {
    const { data, error } = await supabase
      .from("groups")
      .select("id, name")
      .eq("user_id", userId)
      .in("id", groupIds);
    if (error) return { ok: false, error: error.message };
    for (const g of (data ?? []) as { id: string; name: string }[]) names.set(g.id, g.name);
  }

  const items = kept
    .map((r) => ({
      id: r.id,
      title: r.title,
      due_date: r.due_date,
      group_name: r.group_id ? (names.get(r.group_id) ?? null) : null,
      priority: r.priority,
    }))
    // Stable: same-day tasks keep their created order within a priority.
    .sort(
      (a, b) =>
        a.due_date.localeCompare(b.due_date) ||
        (PRIORITY_RANK[a.priority] ?? 1) - (PRIORITY_RANK[b.priority] ?? 1),
    );

  return {
    ok: true,
    value: {
      today,
      days,
      overdue: overdueRes.count ?? 0,
      undated: undatedRes.count ?? 0,
      items,
      truncated,
    },
  };
}

export const listTasksBrief = (userId: string, raw: { status?: unknown; days?: unknown }) =>
  listTasksBriefFor(createServiceClient(), userId, raw);
