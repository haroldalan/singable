// The little of Node the tests use, declared here so the server needs no @types/node (its code
// is typed against Cloudflare Workers; the two sets of globals clash).

declare module 'node:sqlite' {
  export class StatementSync {
    all(...params: unknown[]): unknown[];
    get(...params: unknown[]): unknown;
    run(...params: unknown[]): { changes: number | bigint; lastInsertRowid: number | bigint };
  }
  export class DatabaseSync {
    constructor(path: string);
    exec(sql: string): void;
    prepare(sql: string): StatementSync;
    close(): void;
  }
}

/** A file's text, read by Vite (vitest): `import schema from '../schema.sql?raw'`. */
declare module '*.sql?raw' {
  const text: string;
  export default text;
}
