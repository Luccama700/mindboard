import "server-only";

// The account's money for the live desk: what the accounts hold, what repeats,
// the newest lines of the ledger, and the old app's own forecast.
//
// IT IS NOT A SECOND FORECAST. `buildFinanceForecast` is what the old Finance
// page's numbers and Claude's answers come from, run here on the person's own
// session. Nothing is worked out again.
//
// THE FORECAST FAILS ALONE: without it the accounts and the ledger still show,
// and one sentence says what is missing. It also fails WHOLE. The old app counts
// a list it could not read as an empty one, so a refused list of bills would draw
// a richer month and refused accounts would start it from zero. A wrong balance
// is worse than none, so nothing is drawn then. Only missing shifts leave it
// standing: it is then too low, never too high, and a note says so.

import { computeIncomeByDate, expensesOnDate, type RecurringRule } from "@/app/_components/finance-projection";
import { buildFinanceForecast } from "@/app/lib/finance/forecast";
import { zonedDateKey } from "@/app/lib/snapshots/zoned-time";
import type { DateKey, Instant } from "@/app/lib/v2/types";
import type { MoneyDay, MoneyRow, MoneyScreenData } from "@/app/lib/v2/view/desk-data";

import { LiveReadError, part } from "./part";
import type { LiveReader } from "./rows";
import { LIVE_COPY } from "./words";

/** The longest span a Money pane shows, in days. */
const FORECAST_DAYS = 60;
/** The most ledger lines a pane shows. */
const LEDGER_ROWS = 50;

export interface MoneyAsk {
  now: Instant;
  /** The planned day, as every other pane has it. */
  date: DateKey;
  timeZone: string;
  /** The everyday estimate typed in by hand in the old app, or null. */
  dailySpendEstimate: number | null;
  forecastMs: number;
}

export interface LiveMoney {
  money: MoneyScreenData;
  /** One sentence per piece of it that could not be read. */
  notes: string[];
  /** The sentence for the panes the forecast draws, when there is none. */
  forecastTrouble: string | null;
}

interface RecurringRow {
  id: string;
  name: string;
  amount: number | string;
  frequency: string;
  day_of_month: number | null;
  weekday: number | null;
  interval_days: number | null;
  start_date: string | null;
}

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/**
 * A bill's schedule in words. "monthly on day N" is the one form the money view
 * reads back to name a bill on its day (`marksOf`), so it is spelled exactly so.
 */
export function scheduleWords(row: Omit<RecurringRow, "id" | "name" | "amount">): string {
  if (row.frequency === "monthly") return `monthly on day ${row.day_of_month ?? 1}`;
  if (row.frequency === "weekly") return `weekly on ${WEEKDAYS[row.weekday ?? 0] ?? WEEKDAYS[0]}`;
  if (row.frequency === "daily") return "daily";
  const every = `every ${row.interval_days ?? 1} days`;
  return row.start_date === null ? every : `${every} from ${row.start_date}`;
}

/**
 * What is due on one day by the account's own rules: its bills, and its fixed
 * monthly pay. Pay by the hour is not in it: the old forecast works that out
 * from tomorrow on only.
 */
function dueOn(
  day: DateKey,
  bills: readonly RecurringRow[],
  income: ReadonlyArray<{ id: string; fixed_amount: number | string | null; fixed_day: number | null }>,
): Pick<MoneyDay, "inflow" | "outflow"> {
  const rules = bills.map((row) => ({ ...row, amount: Number(row.amount) }) as RecurringRule);
  const fixed = income
    .filter((row) => row.fixed_amount !== null && row.fixed_day !== null)
    .map((row) => ({
      id: row.id,
      hourly_wage: 0,
      tax_rate: 0,
      pay_frequency: null,
      anchor_payday: null,
      period_start: null,
      period_end: null,
      fixed_amount: Number(row.fixed_amount),
      fixed_day: row.fixed_day,
    }));
  return {
    inflow: computeIncomeByDate(fixed, {}, { start: day, end: day })[day] ?? 0,
    outflow: expensesOnDate(rules, day),
  };
}

type Named = { name: string } | { name: string }[] | null;

const nameOf = (value: Named): string | null =>
  (Array.isArray(value) ? value[0]?.name : value?.name) ?? null;

interface LedgerRow {
  id: string;
  occurred_at: string;
  direction: "in" | "out";
  amount: number | string;
  note: string | null;
  accounts: Named;
  spending_categories: Named;
}

/** Throws when the accounts, the bills, the income or the ledger cannot be read. */
export async function readMoney({ client, userId }: LiveReader, ask: MoneyAsk): Promise<LiveMoney> {
  const notes = new Set<string>();
  let rowsUnread = false;
  // The forecast starts on the calendar day, as the old app has it: a balance is
  // today's, even while the planned day is still last night's.
  const calendarToday = zonedDateKey(Date.parse(ask.now), ask.timeZone);

  const [accounts, recurring, income, ledger, forecast] = await Promise.all([
    client
      .from("accounts")
      .select("id, name, type, balance, currency")
      .eq("user_id", userId)
      .eq("archived", false)
      // The oldest account names the currency, here as everywhere in the old app.
      .order("created_at", { ascending: true })
      .order("id", { ascending: true }),
    client
      .from("recurring_expenses")
      .select("id, name, amount, frequency, day_of_month, weekday, interval_days, start_date")
      .eq("user_id", userId)
      .eq("archived", false)
      .order("created_at", { ascending: true })
      .order("id", { ascending: true }),
    client
      .from("income_sources")
      .select("id, name, fixed_amount, fixed_day")
      .eq("user_id", userId)
      .eq("archived", false)
      .order("created_at", { ascending: true })
      .order("id", { ascending: true }),
    client
      .from("balance_changes")
      .select("id, occurred_at, direction, amount, note, accounts(name), spending_categories(name)")
      .eq("user_id", userId)
      .order("occurred_at", { ascending: false })
      .order("created_at", { ascending: false })
      .order("id", { ascending: true })
      .limit(LEDGER_ROWS),
    part("forecast", ask.now, ask.forecastMs, () =>
      buildFinanceForecast({
        supabase: client,
        userId,
        today: calendarToday,
        days: FORECAST_DAYS,
        dailySpendEstimate: ask.dailySpendEstimate,
        timeZone: ask.timeZone,
        onTrouble: (what) => {
          if (what === "shifts") notes.add(LIVE_COPY.shifts);
          else rowsUnread = true;
        },
      }),
    ),
  ]);
  if (accounts.error || recurring.error || income.error || ledger.error) throw new LiveReadError();
  const known = forecast.ok && !rowsUnread ? forecast.value : null;
  if (known === null) {
    notes.clear();
    notes.add(LIVE_COPY.forecast);
  }

  const accountRows = (accounts.data ?? []) as Array<{
    id: string;
    name: string;
    type: string;
    balance: number | string;
    currency: string;
  }>;
  const incomeRows = (income.data ?? []) as Array<{
    id: string;
    name: string;
    fixed_amount: number | string | null;
    fixed_day: number | null;
  }>;
  const bills = (recurring.data ?? []) as RecurringRow[];
  const rows = ((ledger.data ?? []) as unknown as LedgerRow[]).map(
    (row): MoneyRow => ({
      id: row.id,
      on: row.occurred_at,
      direction: row.direction,
      amount: Number(row.amount),
      account: nameOf(row.accounts) ?? "",
      category: nameOf(row.spending_categories),
      note: row.note ?? "",
    }),
  );

  return {
    money: {
      today: ask.date,
      currency: accountRows[0]?.currency ?? "USD",
      takenAt: ask.now,
      ledgerLastOn: rows[0]?.on ?? null,
      accounts: accountRows.map((row) => ({
        id: row.id,
        name: row.name,
        kind: row.type,
        balance: Number(row.balance),
        currency: row.currency,
      })),
      forecast: (known?.days ?? []).map(
        (day): MoneyDay => ({
          date: day.date,
          // For its own first day the forecast gives what the ledger already
          // holds, and a pane names these as what is coming: money spent this
          // morning would stand there as a bill. So today has what is due today.
          ...(day.date === calendarToday
            ? dueOn(day.date, bills, incomeRows)
            : { inflow: day.inflow, outflow: day.outflow }),
          everyday: day.estimatedEverydaySpend,
          groceries: day.estimatedGroceries,
          projected: day.projectedNetWorth,
        }),
      ),
      everyday:
        known === null
          ? { dailyRate: 0, confident: false, manualFallback: null }
          : {
              dailyRate: known.everydaySpend.dailyRate,
              confident: known.everydaySpend.confident,
              manualFallback: known.everydaySpend.manualFallback,
            },
      bills: bills.map((row) => ({
        id: row.id,
        name: row.name,
        amount: Number(row.amount),
        schedule: scheduleWords(row),
      })),
      income: incomeRows.map((row) => ({
        id: row.id,
        name: row.name,
        fixedMonthly:
          row.fixed_amount === null || row.fixed_day === null
            ? null
            : { amount: Number(row.fixed_amount), dayOfMonth: row.fixed_day },
      })),
      rows,
    },
    notes: [...notes],
    forecastTrouble: known === null ? LIVE_COPY.forecast : null,
  };
}
