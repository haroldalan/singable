// storage.local cache with an index for least-recently-used eviction, plus a small
// in-memory layer (the service worker can be stopped at any time, so memory is a bonus).

const INDEX = 'cache-index';
const MAX_ENTRIES = 2000;
const memory = new Map<string, unknown>();

interface Entry<T> { v: T; t: number; ttl?: number }

/** Entries written before every entry had to say how long it is kept (4.0.0 and earlier). */
const LEGACY_TTL = 90 * 24 * 3600_000;
const expired = (e: Entry<unknown>, now: number) => now - e.t > (e.ttl ?? LEGACY_TTL);
/** Entries read at a time when the sweep looks for expired ones. */
const SWEEP_BATCH = 100;

let index: Record<string, number> | null = null;
let indexLoading: Promise<Record<string, number>> | null = null;
let saveTimer: ReturnType<typeof setTimeout> | null = null;

/** Keys in storage.local that are not cache entries: never indexed, never evicted. */
const SWEPT = 'cache-swept';
const notCache = (k: string) => k === INDEX || k === SWEPT || k.startsWith('pause:');
/** How often stored entries are checked against the index. */
const SWEEP_EVERY = 24 * 3600_000;

/**
 * The index, read from storage once per worker life. Callers that arrive together (a song's
 * lyrics, romanization and translation are asked at once as the worker wakes) share one read:
 * each used to read its own copy, and entries written to a copy that lost were never listed,
 * so never evicted (2026-11-14).
 */
function loadIndex(): Promise<Record<string, number>> {
  if (index) return Promise.resolve(index);
  indexLoading ??= (async () => {
    const stored = ((await chrome.storage.local.get(INDEX))[INDEX] as Record<string, number>) ?? {};
    // Cleared while the read was under way (cacheClear): the empty index stands.
    index ??= stored;
    void sweep(index).catch(() => {});
    return index;
  })().finally(() => { indexLoading = null; });
  return indexLoading;
}

/**
 * Once a day: entries in storage the index doesn't list (left by the race above, or by a
 * worker stopped before the index was saved) are listed as the oldest, so they are the first
 * to go when the cache is full instead of staying for ever.
 */
async function sweep(idx: Record<string, number>): Promise<void> {
  const local = chrome.storage.local as chrome.storage.LocalStorageArea & { getKeys?: () => Promise<string[]> };
  const last = Number((await local.get(SWEPT))[SWEPT]) || 0;
  if (Date.now() - last < SWEEP_EVERY) return;
  const keys = (typeof local.getKeys === 'function' ? await local.getKeys() : Object.keys(await local.get(null))).filter((k) => !notCache(k));
  const now = Date.now();
  let changed = false;
  for (let i = 0; i < keys.length; i += SWEEP_BATCH) {
    const batch = keys.slice(i, i + SWEEP_BATCH);
    const got = (await local.get(batch)) as Record<string, Entry<unknown> | undefined>;
    // Past its date: off the device now, whether or not anyone asks for it again.
    const dead = batch.filter((k) => !got[k] || typeof got[k]!.t !== 'number' || expired(got[k]!, now));
    for (const k of dead) { delete idx[k]; memory.delete(k); }
    if (dead.length) await local.remove(dead);
    for (const k of batch) {
      if (dead.includes(k) || k in idx) continue;
      idx[k] = 0;
      changed = true;
    }
    changed ||= dead.length > 0;
  }
  await local.set({ [SWEPT]: now });
  if (changed) scheduleIndexSave();
}

function scheduleIndexSave() {
  if (saveTimer) return;
  saveTimer = setTimeout(async () => {
    saveTimer = null;
    const idx = await loadIndex();
    const keys = Object.keys(idx);
    if (keys.length > MAX_ENTRIES) {
      const old = keys.sort((a, b) => idx[a] - idx[b]).slice(0, keys.length - MAX_ENTRIES);
      for (const k of old) { delete idx[k]; memory.delete(k); }
      await chrome.storage.local.remove(old);
    }
    await chrome.storage.local.set({ [INDEX]: idx });
  }, 2000);
}

export async function cacheGet<T>(key: string): Promise<T | undefined> {
  const now = Date.now();
  let e = memory.get(key) as Entry<T> | undefined;
  if (!e) {
    e = (await chrome.storage.local.get(key))[key] as Entry<T> | undefined;
    if (e) memory.set(key, e);
  }
  if (!e) return undefined;
  if (expired(e, now)) {
    // Expired: gone from the device too, not only ignored (the policy says entries expire).
    void cacheDelete(key).catch(() => {});
    return undefined;
  }
  (await loadIndex())[key] = now;
  scheduleIndexSave();
  return e.v;
}

/** `ttlMs` is required: nothing is stored without a date to leave by (PRIVACY_POLICY.md). */
export async function cacheSet<T>(key: string, v: T, ttlMs: number): Promise<void> {
  const e: Entry<T> = { v, t: Date.now(), ttl: ttlMs };
  memory.set(key, e);
  if (memory.size > 300) memory.delete(memory.keys().next().value!);
  await chrome.storage.local.set({ [key]: e });
  (await loadIndex())[key] = e.t;
  scheduleIndexSave();
}

/** Removes one entry. */
export async function cacheDelete(key: string): Promise<void> {
  memory.delete(key);
  delete (await loadIndex())[key];
  await chrome.storage.local.remove(key);
  scheduleIndexSave();
}

/** Removes everything the extension stored on this device (settings live in storage.sync). */
export async function cacheClear(): Promise<void> {
  memory.clear();
  index = {};
  await chrome.storage.local.clear();
}

/** Bytes stored on this device. */
export async function cacheBytes(): Promise<number> {
  const local = chrome.storage.local as chrome.storage.LocalStorageArea & { getBytesInUse?: (keys: null) => Promise<number> };
  if (local.getBytesInUse) return local.getBytesInUse(null);
  return new Blob([JSON.stringify(await chrome.storage.local.get(null))]).size;
}

/** Runs fn once per key at a time; concurrent callers share the result. */
const running = new Map<string, Promise<unknown>>();
export function once<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const r = running.get(key) as Promise<T> | undefined;
  if (r) return r;
  const p = fn().finally(() => running.delete(key));
  running.set(key, p);
  return p;
}
