// A real SQLite engine for the tests (Node's built-in node:sqlite), behind the two interfaces
// the server's SQL is written against: the Durable Object's SqlStorage (src/sqlstore.ts) and D1
// (src/d1.ts). Only the parts those two files use; the queries themselves run unchanged.
import { DatabaseSync } from 'node:sqlite';

/** Rows as plain objects (node:sqlite's have no prototype, which comparisons trip over). */
const plain = <T>(rows: unknown[]): T[] => rows.map((r) => ({ ...(r as object) }) as T);

/** A query's statements, comments dropped. Enough for this server's SQL: no `;` or `--` inside strings. */
const statements = (query: string) => query.replace(/--.*$/gm, '').split(';').map((s) => s.trim()).filter(Boolean);

/**
 * A Durable Object's `ctx.storage.sql`. As there, `exec` runs every statement in the query; the
 * bindings go to the last, whose rows come back. `rowsWritten` here is the rows changed (the
 * real one also counts index rows, so it is only ever larger).
 */
export function durableSql(db: DatabaseSync = new DatabaseSync(':memory:')): SqlStorage {
  const totalChanges = () => (db.prepare('SELECT total_changes() AS n').get() as { n: number }).n;
  const exec = (query: string, ...bindings: unknown[]) => {
    const all = statements(query);
    const before = totalChanges();
    for (const s of all.slice(0, -1)) db.exec(s);
    const rows = plain<Record<string, unknown>>(db.prepare(all.at(-1)!).all(...bindings));
    return {
      toArray: () => rows,
      one: () => {
        if (rows.length !== 1) throw new Error(`one(): expected exactly one row, got ${rows.length}`);
        return rows[0]!;
      },
      rowsWritten: totalChanges() - before,
    };
  };
  return { exec } as unknown as SqlStorage;
}

/** A D1 database: `prepare().bind().first()/run()` and `batch()` (all or nothing, as in D1). */
export function d1Database(db: DatabaseSync = new DatabaseSync(':memory:')): D1Database {
  const statement = (query: string, args: unknown[] = []) => ({
    bind: (...values: unknown[]) => statement(query, values),
    first: async () => plain(db.prepare(query).all(...args))[0] ?? null,
    run: async () => ({ success: true, results: [], meta: { changes: Number(db.prepare(query).run(...args).changes) } }),
  });
  const batch = async (all: { run(): Promise<unknown> }[]) => {
    db.exec('BEGIN');
    try {
      const results = [];
      for (const s of all) results.push(await s.run());
      db.exec('COMMIT');
      return results;
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  };
  return { prepare: (query: string) => statement(query), batch } as unknown as D1Database;
}

/** For the tests' own look at the tables. */
export const rowsOf = <T>(db: DatabaseSync, query: string, ...args: unknown[]) => plain<T>(db.prepare(query).all(...args));

export { DatabaseSync };
