// `npm run stats`: how the translation server is doing.
//
// From Analytics Engine (src/stats.ts), since 2026-11-30: any AI resting (its day spent, its key
// refused), how every request was answered (the cache's hit rate, per language), the songs each
// model translated, what the backlog did per pair of languages, and how fast.
// It needs a read-only API token, made once in the Cloudflare dashboard (My Profile > API
// Tokens > Create Token > Custom: Account > Account Analytics > Read), kept out of the repo:
//   export CLOUDFLARE_STATS_TOKEN=...      (in your shell, or a line in server/.dev.vars.stats)
// From D1: the AI's tokens per day, the songs cached, and the events written before 2026-11-30.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';

const DATASET = 'singable_stats';
const DB = 'spotify-karaoke-translate';
const here = new URL('..', import.meta.url);

function wrangler(args) {
  return execFileSync('npx', ['wrangler', ...args], { cwd: here, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
}

function d1(sql) {
  return JSON.parse(wrangler(['d1', 'execute', DB, '--remote', '--json', '--command', sql])).map((r) => r.results);
}

function token() {
  if (process.env.CLOUDFLARE_STATS_TOKEN) return process.env.CLOUDFLARE_STATS_TOKEN;
  const file = new URL('.dev.vars.stats', here);
  if (!existsSync(file)) return null;
  return readFileSync(file, 'utf8').match(/CLOUDFLARE_STATS_TOKEN\s*=\s*"?([^"\s]+)/)?.[1] ?? null;
}

function account() {
  return process.env.CLOUDFLARE_ACCOUNT_ID ?? wrangler(['whoami']).match(/[0-9a-f]{32}/)?.[0];
}

async function sql(acct, tok, query) {
  const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${acct}/analytics_engine/sql`, {
    method: 'POST',
    headers: { authorization: `Bearer ${tok}` },
    body: `${query} FORMAT JSON`,
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`Analytics Engine ${res.status}: ${text.slice(0, 300)}`);
  return JSON.parse(text).data;
}

const n = (v) => Math.round(Number(v) || 0);
const pct = (a, b) => (b ? `${((100 * a) / b).toFixed(1)}%` : '-');

async function analyticsEngine() {
  const tok = token();
  if (!tok) {
    console.log('\nAnalytics Engine: no CLOUDFLARE_STATS_TOKEN (see the top of scripts/stats.mjs). Skipped.');
    return;
  }
  const acct = account();
  const since = (days) => `timestamp > NOW() - INTERVAL '${days}' DAY`;

  // First, so a key refused or a day spent is seen at once (src/providers.ts). 'minute' rests
  // are a key's per-minute limit: normal under load.
  const rests = await sql(acct, tok, `SELECT blob6 AS ai, blob2 AS why, SUM(_sample_interval) AS n, MAX(timestamp) AS last FROM ${DATASET} WHERE blob1 = 'provider' AND ${since(2)} GROUP BY ai, why ORDER BY last DESC`);
  const serious = rests.filter((r) => r.why !== 'minute');
  if (serious.length) {
    console.log('\n!! AIs resting, last 2 days (key-refused: a key revoked or wrong, needs a new one; quota: its free day was spent):');
    console.table(serious.map((r) => ({ ai: r.ai, why: r.why, times: n(r.n), last: String(r.last).slice(0, 16) })));
  } else {
    console.log('\nNo AI resting for a spent day or a refused key in the last 2 days.');
  }

  const byDay = await sql(acct, tok, `SELECT toStartOfInterval(timestamp, INTERVAL '1' DAY) AS day, blob1 AS kind, blob2 AS what, SUM(_sample_interval) AS n FROM ${DATASET} WHERE ${since(7)} GROUP BY day, kind, what ORDER BY day DESC, kind, n DESC`);
  console.log('\nEvery request and backlog event, by UTC day (7 days):');
  console.table(byDay.map((r) => ({ day: String(r.day).slice(0, 10), kind: r.kind, what: r.what, n: n(r.n) })));

  const cache = await sql(acct, tok, `SELECT blob3 AS route, blob5 AS target, blob2 AS what, SUM(_sample_interval) AS n FROM ${DATASET} WHERE blob1 = 'request' AND blob3 != 'other' AND ${since(1)} GROUP BY route, target, what`);
  const rows = {};
  for (const r of cache) {
    const k = `${r.route} ${r.target || '-'}`;
    const t = (rows[k] ??= { route: r.route, target: r.target || '-', asked: 0, cached: 0, new: 0, refused: 0 });
    const c = n(r.n);
    t.asked += c;
    if (r.what === 'edge' || r.what === 'db') t.cached += c;
    else if (['none', 'edge-none', 'ai', 'queued', 'gave-up', 'daily-limit', 'found'].includes(r.what)) t.new += c;
    else t.refused += c;
  }
  console.log('\nThe cache, last 24 hours (lookup: is it translated? translate: the song\'s lines):');
  console.table(Object.values(rows).sort((a, b) => b.asked - a.asked).map((t) => ({ ...t, 'from cache': pct(t.cached, t.cached + t.new) })));

  // Gemma's neurons from its tokens (Workers AI pricing, 2026-11-18: 9,091 per 1M in, 27,273 per
  // 1M out); 10,000 a day are free.
  const models = await sql(acct, tok, `SELECT toStartOfInterval(timestamp, INTERVAL '1' DAY) AS day, blob6 AS model, SUM(_sample_interval) AS songs, SUM(_sample_interval * double3) AS input, SUM(_sample_interval * double4) AS output FROM ${DATASET} WHERE blob1 = 'backlog' AND blob2 = 'translated' AND ${since(7)} GROUP BY day, model ORDER BY day DESC, songs DESC`);
  console.log('\nSongs translated per model, by UTC day (7 days):');
  console.table(models.map((r) => ({
    day: String(r.day).slice(0, 10), model: r.model || '(before 2026-11-30)', songs: n(r.songs), 'input tokens': n(r.input), 'output tokens': n(r.output),
    'neurons (of 10,000)': String(r.model).startsWith('@cf/') ? n((r.input * 9091 + r.output * 27273) / 1e6) : '',
  })));

  const pairs = await sql(acct, tok, `SELECT blob4 AS language, blob5 AS target, blob2 AS what, SUM(_sample_interval) AS n, SUM(_sample_interval * double4) AS output FROM ${DATASET} WHERE blob1 = 'backlog' AND ${since(7)} GROUP BY language, target, what`);
  const p = {};
  for (const r of pairs) {
    const t = (p[`${r.language}>${r.target}`] ??= { pair: `${r.language} > ${r.target}`, queued: 0, translated: 0, 'failed tries': 0, 'given up': 0, 'output tokens': 0 });
    const c = n(r.n);
    if (r.what === 'queued') t.queued += c;
    else if (r.what === 'translated') t.translated += c;
    else if (r.what === 'gave-up' || r.what === 'dropped') t['given up'] += c;
    else if (r.what !== 'ai-busy') t['failed tries'] += c;
    t['output tokens'] += n(r.output);
  }
  console.log('\nNew songs per pair of languages, 7 days (failed tries: unusable answers and AI errors):');
  console.table(Object.values(p).sort((a, b) => b.queued - a.queued).slice(0, 30));

  const failures = await sql(acct, tok, `SELECT blob7 AS why, blob2 AS what, SUM(_sample_interval) AS n FROM ${DATASET} WHERE blob1 = 'request' AND blob3 = 'lyrics' AND (blob7 != '' OR blob2 = 'upstream-failed') AND ${since(7)} GROUP BY why, what`);
  if (failures.length) {
    const f = {};
    for (const r of failures) {
      const t = (f[r.why] ??= { why: r.why || '(not recorded)', failed: 0, 'answered all the same': 0 });
      t[r.what === 'upstream-failed' ? 'failed' : 'answered all the same'] += n(r.n);
    }
    console.log('\nNetEase requests that failed, 7 days, and why (each is asked once more when it fails quickly):');
    console.table(Object.values(f).sort((a, b) => b.failed - a.failed));
  }

  const speed = await sql(acct, tok, `SELECT blob2 AS what, SUM(_sample_interval) AS n, SUM(_sample_interval * double2) / SUM(_sample_interval) AS ms FROM ${DATASET} WHERE blob1 = 'request' AND ${since(1)} GROUP BY what ORDER BY n DESC`);
  console.log('\nHow requests were answered, last 24 hours, and how fast on average:');
  console.table(speed.map((r) => ({ what: r.what, n: n(r.n), 'avg ms': n(r.ms) })));
}

const [usage, cached, old] = d1(
  'SELECT day, songs, input, output FROM usage ORDER BY day DESC LIMIT 7; ' +
  'SELECT count(*) AS songs_cached FROM translations; ' +
  "SELECT day, event, count FROM events WHERE day >= date('now', '-6 days') AND event NOT LIKE 'song-%' ORDER BY day DESC, count DESC",
);
console.log('The AI, by UTC day (tokens):');
console.table(usage);
console.log(`Songs translated and cached: ${cached[0]?.songs_cached}`);
if (old.length) {
  console.log('\nEvents written to D1 before 2026-11-30:');
  console.table(old);
}
await analyticsEngine();
try {
  const status = await (await fetch('https://spotify-karaoke-translate.uno-worker.workers.dev/v1/backlog')).json();
  console.log('\nThe backlog now:', status);
} catch {}
