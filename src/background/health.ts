// Whether each outside service is answering, for the popup's status section.
// Kept in storage.session (cleared when the browser closes), one entry per service: a
// service's entry is written on its own, so recording one never touches another's, whatever
// this worker has or hasn't read yet. Memory stands in where there is no session storage.

export type Source = 'lrclib' | 'ytm' | 'unison' | 'google' | 'ai';
const SOURCES: Source[] = ['lrclib', 'ytm', 'unison', 'google', 'ai'];

export interface SourceHealth {
  ok: boolean;
  /** When this was last seen (ms). */
  at: number;
  /** Why it failed, when it did. */
  detail?: string;
}

const keyOf = (source: Source) => `health:${source}`;
const memory: Partial<Record<Source, SourceHealth>> = {};

const session = () => (globalThis as { chrome?: typeof chrome }).chrome?.storage?.session;

export function recordHealth(source: Source, ok: boolean, detail?: string) {
  const entry: SourceHealth = { ok, at: Date.now(), ...(detail ? { detail: detail.slice(0, 200) } : {}) };
  memory[source] = entry;
  void session()?.set({ [keyOf(source)]: entry }).catch(() => {});
}

export async function getHealth(): Promise<Partial<Record<Source, SourceHealth>>> {
  const stored = ((await session()?.get(SOURCES.map(keyOf)).catch(() => undefined)) ?? {}) as Record<string, SourceHealth | undefined>;
  const out: Partial<Record<Source, SourceHealth>> = {};
  for (const s of SOURCES) {
    const newest = [memory[s], stored[keyOf(s)]].filter((h): h is SourceHealth => !!h).sort((a, b) => b.at - a.at)[0];
    if (newest) out[s] = newest;
  }
  return out;
}

/** Wraps a request to a source: records success, or failure with its reason. */
export async function tracked<T>(source: Source, run: () => Promise<T>): Promise<T> {
  try {
    const v = await run();
    recordHealth(source, true);
    return v;
  } catch (e) {
    recordHealth(source, false, String((e as Error)?.message || e));
    throw e;
  }
}
