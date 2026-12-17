// A small PostgREST-shaped client over PGlite, for running the REAL query
// chains of the widget tools (joints, pet care, set_daily_log,
// list_tasks_brief, share links) against the REAL migrated schema.
//
// Why not the in-memory fakes (urc-fake-db.ts): those check scoping logic, but
// not the schema. Here every CHECK constraint, unique index, composite FK and
// column name in 0068/0069 answers for itself, and the tenant filters are real
// SQL WHERE clauses over two tenants' rows.
//
// It runs as the PGlite superuser, i.e. like the service-role client: RLS is
// NOT applied, so a missing `.eq("user_id", …)` shows up as a cross-tenant
// row, which is exactly what the isolation tests look for. RLS itself is
// tested separately with `set role authenticated`.
//
// Only the subset these modules use is implemented; anything else throws, so
// a chain this adapter does not understand fails loudly instead of returning
// a plausible empty answer.

import type { PGlite } from "@electric-sql/pglite";

type Row = Record<string, unknown>;
type PgError = { message: string; code?: string };
type Outcome = { data: unknown; error: PgError | null; count?: number | null };

const ident = (name: string) => {
  if (!/^[a-z_][a-z0-9_]*$/.test(name)) throw new Error(`adapter: bad identifier ${name}`);
  return `"${name}"`;
};

// PostgREST's JSON shapes: date as YYYY-MM-DD, timestamptz as ISO 8601,
// numeric as a JSON number.
function isoFromPg(raw: string): string {
  let s = raw.replace(" ", "T");
  if (/[+-]\d{2}$/.test(s)) s += ":00";
  return new Date(s).toISOString();
}
const PARSERS = {
  1082: (v: string) => v,
  1114: (v: string) => isoFromPg(`${v}Z`),
  1184: (v: string) => isoFromPg(v),
  1700: (v: string) => Number(v),
};

type Op = "select" | "insert" | "update" | "upsert" | "delete";

class Query implements PromiseLike<Outcome> {
  private op: Op = "select";
  private columns = "*";
  private returning: string | null = null;
  private countExact = false;
  private head = false;
  private where: string[] = [];
  private params: unknown[] = [];
  private orders: string[] = [];
  private limitN: number | null = null;
  private offsetN: number | null = null;
  private payload: Row = {};
  private conflict: string[] = [];
  private mode: "many" | "single" | "maybe" = "many";

  constructor(
    private readonly db: PGlite,
    private readonly table: string,
  ) {}

  private p(value: unknown): string {
    this.params.push(value);
    return `$${this.params.length}`;
  }

  select(columns = "*", options?: { count?: "exact"; head?: boolean }) {
    if (this.op === "select") {
      this.columns = columns;
      this.countExact = options?.count === "exact";
      this.head = options?.head === true;
    } else {
      this.returning = columns;
    }
    return this;
  }
  insert(row: Row) {
    this.op = "insert";
    this.payload = row;
    return this;
  }
  upsert(row: Row, options?: { onConflict?: string }) {
    this.op = "upsert";
    this.payload = row;
    this.conflict = (options?.onConflict ?? "").split(",").map((c) => c.trim()).filter(Boolean);
    if (this.conflict.length === 0) throw new Error("adapter: upsert needs onConflict");
    return this;
  }
  update(patch: Row) {
    this.op = "update";
    this.payload = patch;
    return this;
  }
  delete() {
    this.op = "delete";
    return this;
  }

  private cmp(column: string, sql: string, value: unknown) {
    this.where.push(`${ident(column)} ${sql} ${this.p(value)}`);
    return this;
  }
  eq(c: string, v: unknown) {
    return this.cmp(c, "=", v);
  }
  neq(c: string, v: unknown) {
    return this.cmp(c, "<>", v);
  }
  gt(c: string, v: unknown) {
    return this.cmp(c, ">", v);
  }
  gte(c: string, v: unknown) {
    return this.cmp(c, ">=", v);
  }
  lt(c: string, v: unknown) {
    return this.cmp(c, "<", v);
  }
  lte(c: string, v: unknown) {
    return this.cmp(c, "<=", v);
  }
  in(c: string, values: unknown[]) {
    if (values.length === 0) this.where.push("false");
    else this.where.push(`${ident(c)} in (${values.map((v) => this.p(v)).join(", ")})`);
    return this;
  }
  is(c: string, v: null) {
    if (v !== null) throw new Error("adapter: is() supports null only");
    this.where.push(`${ident(c)} is null`);
    return this;
  }
  order(c: string, options?: { ascending?: boolean }) {
    this.orders.push(`${ident(c)} ${options?.ascending === false ? "desc" : "asc"}`);
    return this;
  }
  limit(n: number) {
    this.limitN = n;
    return this;
  }
  range(from: number, to: number) {
    this.offsetN = from;
    this.limitN = to - from + 1;
    return this;
  }
  single() {
    this.mode = "single";
    return this;
  }
  maybeSingle() {
    this.mode = "maybe";
    return this;
  }

  private list(columns: string): string {
    if (columns.trim() === "*") return "*";
    return columns
      .split(",")
      .map((c) => c.trim())
      .filter(Boolean)
      .map((c) => {
        if (c.includes("(")) throw new Error(`adapter: embeds are not supported (${c})`);
        return ident(c);
      })
      .join(", ");
  }

  private whereSql(): string {
    return this.where.length > 0 ? ` where ${this.where.join(" and ")}` : "";
  }

  private build(): string {
    const t = `public.${ident(this.table)}`;
    if (this.op === "select") {
      if (this.head) return `select count(*)::int as n from ${t}${this.whereSql()}`;
      let sql = `select ${this.list(this.columns)} from ${t}${this.whereSql()}`;
      if (this.orders.length > 0) sql += ` order by ${this.orders.join(", ")}`;
      if (this.limitN !== null) sql += ` limit ${this.limitN}`;
      if (this.offsetN !== null) sql += ` offset ${this.offsetN}`;
      return sql;
    }
    const ret = this.returning !== null ? ` returning ${this.list(this.returning)}` : "";
    const keys = Object.keys(this.payload);
    if (this.op === "insert" || this.op === "upsert") {
      const values = keys.map((k) => this.p(this.payload[k]));
      let sql = `insert into ${t} (${keys.map(ident).join(", ")}) values (${values.join(", ")})`;
      if (this.op === "upsert") {
        const sets = keys
          .filter((k) => !this.conflict.includes(k))
          .map((k) => `${ident(k)} = excluded.${ident(k)}`);
        sql += ` on conflict (${this.conflict.map(ident).join(", ")}) do update set ${sets.join(", ")}`;
      }
      return sql + ret;
    }
    if (this.op === "update") {
      // SET params first, then WHERE params: rebuild so the numbering matches.
      const whereParams = this.params;
      this.params = [];
      const sets = keys.map((k) => `${ident(k)} = ${this.p(this.payload[k])}`);
      const shift = this.params.length;
      const where = this.where.map((w) => w.replace(/\$(\d+)/g, (_, n) => `$${Number(n) + shift}`));
      this.params.push(...whereParams);
      return `update ${t} set ${sets.join(", ")}${where.length ? ` where ${where.join(" and ")}` : ""}${ret}`;
    }
    return `delete from ${t}${this.whereSql()}${ret}`;
  }

  private async run(): Promise<Outcome> {
    try {
      const sql = this.build();
      const result = await this.db.query<Row>(sql, this.params, { parsers: PARSERS });
      if (this.op === "select" && this.head) {
        return { data: null, error: null, count: Number(result.rows[0]?.n ?? 0) };
      }
      const rows = this.op === "select" || this.returning !== null ? result.rows : null;
      const count = this.countExact ? (rows?.length ?? 0) : null;
      if (this.mode === "single") {
        if (!rows || rows.length !== 1) {
          return { data: null, error: { message: `expected one row, got ${rows?.length ?? 0}` } };
        }
        return { data: rows[0], error: null, count };
      }
      if (this.mode === "maybe") {
        if (rows && rows.length > 1) return { data: null, error: { message: "more than one row" } };
        return { data: rows?.[0] ?? null, error: null, count };
      }
      return { data: rows, error: null, count };
    } catch (e) {
      const err = e as { message?: string; code?: string };
      return { data: null, error: { message: err.message ?? String(e), code: err.code } };
    }
  }

  then<A = Outcome, B = never>(
    onfulfilled?: ((value: Outcome) => A | PromiseLike<A>) | null,
    onrejected?: ((reason: unknown) => B | PromiseLike<B>) | null,
  ): PromiseLike<A | B> {
    return this.run().then(onfulfilled, onrejected);
  }
}

export function pgClient(db: PGlite) {
  const tables: string[] = [];
  return {
    /** Every table a chain was built on, in order (for "what did it touch" assertions). */
    tables,
    from(table: string) {
      tables.push(table);
      return new Query(db, table);
    },
    rpc() {
      throw new Error("adapter: rpc is not supported");
    },
    auth: {
      admin: {
        async getUserById(id: string) {
          const { rows } = await db.query<{ id: string; raw_user_meta_data: unknown }>(
            "select id, raw_user_meta_data from auth.users where id = $1",
            [id],
          );
          const row = rows[0];
          if (!row) return { data: { user: null }, error: { message: "user not found" } };
          return {
            data: { user: { id: row.id, user_metadata: row.raw_user_meta_data ?? {} } },
            error: null,
          };
        },
      },
    },
  };
}
