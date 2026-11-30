// The backlog's store in memory, for the tests (sqlstore.ts is the real one; test/sql.test.ts
// checks the two agree).
import type { Job, JobStore, Usage } from '../src/backlog';

export function memoryJobs(): JobStore & { jobs: Map<string, Job> } {
  const jobs = new Map<string, Job>();
  /** `day|who|key` -> the characters it charged. */
  const seen = new Map<string, number>();
  const usage = new Map<string, Usage>();
  const givenUp = new Map<string, number>();
  const meta = new Map<string, string>();
  const counts = new Map<string, number>();
  const waiting = (except: Set<string>) =>
    [...jobs.values()].filter((j) => !except.has(j.key)).sort((a, b) => b.listeners - a.listeners || a.firstSeen - b.firstSeen);
  return {
    jobs,
    get: (k) => (jobs.has(k) ? structuredClone(jobs.get(k)!) : null),
    put: (j) => { jobs.set(j.key, structuredClone(j)); },
    remove: (k) => { jobs.delete(k); },
    next: (n, except) => waiting(except).slice(0, n),
    size: (except = new Set()) => waiting(except).length,
    // As sqlstore.ts counts them (test/sql.test.ts), also for a song that is itself in `except`.
    ahead: (job, except) => waiting(except).filter((j) => j.listeners > job.listeners || (j.listeners === job.listeners && j.firstSeen < job.firstSeen)).length,
    markSeen: (d, w, k, chars = 0) => {
      const id = `${d}|${w}|${k}`;
      const first = !seen.has(id);
      seen.set(id, (seen.get(id) ?? 0) + chars);
      return first;
    },
    seenToday: (d, w) => [...seen.keys()].filter((s) => s.startsWith(`${d}|${w}|`)).length,
    charsToday: (d, w) => [...seen].filter(([s]) => s.startsWith(`${d}|${w}|`)).reduce((n, [, chars]) => n + chars, 0),
    usage: (d) => usage.get(d) ?? { songs: 0, input: 0, output: 0 },
    addUsage: (d, i, o, s) => {
      const u = usage.get(d) ?? { songs: 0, input: 0, output: 0 };
      usage.set(d, { songs: u.songs + s, input: u.input + i, output: u.output + o });
    },
    meta: (n) => meta.get(n) ?? null,
    setMeta: (n, v) => { meta.set(n, v); },
    bump: (d, n, by = 1) => { counts.set(`${d}|${n}`, (counts.get(`${d}|${n}`) ?? 0) + by); },
    counts: (d) => Object.fromEntries([...counts].filter(([k]) => k.startsWith(`${d}|`)).map(([k, n]) => [k.slice(d.length + 1), n])),
    giveUp: (k, now) => { givenUp.set(k, now); },
    gaveUpAt: (k) => givenUp.get(k) ?? null,
    forget: (day, before) => {
      for (const s of [...seen.keys()]) if (s.slice(0, 10) < day) seen.delete(s);
      for (const [k, at] of [...givenUp]) if (at < before) givenUp.delete(k);
      let n = 0;
      for (const j of [...jobs.values()]) if (j.lastSeen < before) { jobs.delete(j.key); n++; }
      return n;
    },
  };
}
