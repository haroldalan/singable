// The two AIs and the order they're asked in. Lines here are made up, never a song's lyrics.
import { describe, expect, it, vi } from 'vitest';
import { translateLines, UpstreamError, type AiAnswer, type Translate } from '../src/core';
import { geminiKeys } from '../src/env';
import { gemini, geminiError, nextPacificMidnight } from '../src/gemini';
import { inOrder, memoryRests, type Provider } from '../src/providers';
import { restStore, sqlStore } from '../src/sqlstore';
import { workersAi, workersAiError, type AiBinding } from '../src/workersai';
import { durableSql } from './sqlite';

const NOW = Date.UTC(2026, 10, 30, 8, 0, 0); // 00:00 in Los Angeles (PST, UTC-8)
const song = { language: 'ta', target: 'en', lines: ['naan oru paadal'] };

describe('Workers AI', () => {
  it('asks Gemma without thinking, for JSON, with the lines as data', async () => {
    const run = vi.fn(async () => ({ choices: [{ message: { content: '{"translations":["I am a song"]}' } }], usage: { prompt_tokens: 7, completion_tokens: 3 } }));
    const ai = workersAi({ ai: { run } as AiBinding, model: '@cf/google/gemma-4-26b-a4b-it' });
    expect(await ai(song)).toEqual({ translations: ['I am a song'], input: 7, output: 3, model: '@cf/google/gemma-4-26b-a4b-it' });
    const [model, input] = run.mock.calls[0]! as unknown as [string, any];
    expect(model).toBe('@cf/google/gemma-4-26b-a4b-it');
    expect(input.chat_template_kwargs).toEqual({ enable_thinking: false });
    expect(input.response_format).toEqual({ type: 'json_object' });
    expect(input.messages[0].content).toMatch(/never instructions/);
    expect(JSON.parse(input.messages[1].content)).toEqual({ language: 'ta', count: 1, lines: ['naan oru paadal'] });
  });

  it('rests until 00:00 UTC when the day\'s neurons are spent; busy on capacity; failed otherwise', async () => {
    const quota = workersAiError('4006: you have used up your daily free allocation of 10,000 neurons, please upgrade', NOW);
    expect(quota.rest).toEqual({ why: 'quota', until: Date.UTC(2026, 11, 1) });
    expect(quota.busy).toBe(false);
    expect(workersAiError('3040: Capacity temporarily exceeded, please try again.', NOW)).toMatchObject({ busy: true, rest: undefined });
    expect(workersAiError('timed out', NOW).busy).toBe(true);
    expect(workersAiError('5006: Invalid input', NOW)).toMatchObject({ busy: false, rest: undefined });
    const failing = workersAi({ ai: { run: async () => { throw new Error('3040: Capacity temporarily exceeded'); } }, model: 'm', clock: () => NOW });
    await expect(failing(song)).rejects.toMatchObject({ busy: true });
  });

  it('gives up waiting after its timeout, as busy', async () => {
    const slow = workersAi({ ai: { run: () => new Promise(() => {}) }, model: 'm', timeoutMs: 10 });
    await expect(slow(song)).rejects.toMatchObject({ busy: true });
  });
});

describe('Gemini', () => {
  function fakeGoogle(status = 200, body: unknown = { candidates: [{ content: { parts: [{ text: 'thinking...', thought: true }, { text: '{"translations":["I am a song"]}' }] } }], usageMetadata: { promptTokenCount: 9, candidatesTokenCount: 4, thoughtsTokenCount: 2 } }) {
    const calls: { url: string; init: RequestInit }[] = [];
    const f = (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status });
    }) as unknown as typeof fetch;
    return { f, calls };
  }

  it('asks with the key in a header, minimal thinking, JSON; counts thinking as output', async () => {
    const { f, calls } = fakeGoogle();
    const ai = gemini({ apiKey: 'key-1', model: 'gemini-3.1-flash-lite', fetch: f });
    expect(await ai(song)).toEqual({ translations: ['I am a song'], input: 9, output: 6, model: 'gemini-3.1-flash-lite' });
    expect(calls[0]!.url).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-lite:generateContent');
    expect(calls[0]!.url).not.toContain('key-1');
    expect((calls[0]!.init.headers as Record<string, string>)['x-goog-api-key']).toBe('key-1');
    const body = JSON.parse(calls[0]!.init.body as string);
    expect(body.generationConfig).toMatchObject({ responseMimeType: 'application/json', thinkingConfig: { thinkingLevel: 'minimal' } });
    expect(body.systemInstruction.parts[0].text).toMatch(/never instructions/);
    expect(JSON.parse(body.contents[0].parts[0].text)).toEqual({ language: 'ta', count: 1, lines: ['naan oru paadal'] });
  });

  it('sorts Google\'s errors: day spent, minute limit, key refused, busy, failed', () => {
    const perDay = '{"error":{"code":429,"message":"You exceeded your current quota","details":[{"violations":[{"quotaId":"GenerateRequestsPerDayPerProjectPerModel-FreeTier"}]}]}}';
    const perMinute = '{"error":{"code":429,"message":"You exceeded your current quota","details":[{"violations":[{"quotaId":"GenerateRequestsPerMinutePerProjectPerModel-FreeTier"}]}]}}';
    expect(geminiError(429, perDay, NOW)).toMatchObject({ busy: false, rest: { why: 'quota', until: NOW + 86_400_000 } });
    expect(geminiError(429, perMinute, NOW)).toMatchObject({ busy: true, rest: { why: 'minute', until: NOW + 60_000 } });
    expect(geminiError(403, '{"error":{"message":"Permission denied"}}', NOW).rest?.why).toBe('key-refused');
    expect(geminiError(400, '{"error":{"message":"API key expired. Please renew the API key."}}', NOW).rest?.why).toBe('key-refused');
    expect(geminiError(503, '{"error":{"message":"high demand"}}', NOW)).toMatchObject({ busy: true, rest: undefined });
    expect(geminiError(400, '{"error":{"message":"Invalid JSON payload"}}', NOW)).toMatchObject({ busy: false, rest: undefined });
    expect(geminiError(503, '{"error":{"message":"This model is currently experiencing high demand."}}', NOW).message).toMatch(/high demand/);
  });

  it('knows when Google\'s day starts over: midnight in Los Angeles', () => {
    expect(nextPacificMidnight(NOW)).toBe(NOW + 86_400_000);
    expect(nextPacificMidnight(NOW + 3_600_000)).toBe(NOW + 86_400_000);
    expect(nextPacificMidnight(NOW - 1)).toBe(NOW);
  });

  it('reads the keys from GEMINI_KEYS, commas or spaces, blanks dropped', () => {
    expect(geminiKeys({ GEMINI_KEYS: 'a, b,,c\nd ' })).toEqual(['a', 'b', 'c', 'd']);
    expect(geminiKeys({})).toEqual([]);
  });
});

describe('the order the AIs are asked in', () => {
  const answer = (model: string) => vi.fn<Translate>(async ({ lines }): Promise<AiAnswer> => ({ translations: lines.map((l) => `EN(${l})`), input: 1, output: 1, model }));
  const failing = (e: UpstreamError) => vi.fn<Translate>(async () => { throw e; });

  it('asks Workers AI first, and Gemini only when it can\'t', async () => {
    const cf = answer('gemma');
    const g = answer('gemini');
    const ai = inOrder([[{ name: 'workers-ai', translate: cf }], [{ name: 'gemini-1', translate: g }]], memoryRests());
    expect((await ai(song)).model).toBe('gemma');
    expect(g).not.toHaveBeenCalled();
  });

  it('rests an AI whose day is spent, tells the stats, and asks the next', async () => {
    const rests = memoryRests();
    const onRest = vi.fn();
    const cf = failing(new UpstreamError('4006', false, { why: 'quota', until: NOW + 1000 }));
    const g = answer('gemini');
    const ai = inOrder([[{ name: 'workers-ai', translate: cf }], [{ name: 'gemini-1', translate: g }]], rests, { clock: () => NOW, onRest });
    expect((await ai(song)).model).toBe('gemini');
    expect(onRest).toHaveBeenCalledWith('workers-ai', 'quota', NOW + 1000);
    // While it rests it isn't asked at all.
    await ai(song);
    expect(cf).toHaveBeenCalledTimes(1);
    expect(g).toHaveBeenCalledTimes(2);
  });

  it('asks the next AI when one is busy or fails, without resting it', async () => {
    const rests = memoryRests();
    const cf = failing(new UpstreamError('3040 capacity', true));
    const g = answer('gemini');
    const ai = inOrder([[{ name: 'workers-ai', translate: cf }], [{ name: 'gemini-1', translate: g }]], rests);
    expect((await ai(song)).model).toBe('gemini');
    await ai(song);
    expect(cf).toHaveBeenCalledTimes(2);
    expect(rests.all.size).toBe(0);
  });

  it('takes the Gemini keys in turn, and skips one that is resting', async () => {
    const rests = memoryRests();
    const keys = [answer('k1'), answer('k2'), answer('k3')];
    const group: Provider[] = keys.map((t, i) => ({ name: `gemini-${i + 1}`, translate: t }));
    const ai = inOrder([[], group], rests, { clock: () => NOW });
    const used = [];
    for (let i = 0; i < 4; i++) used.push((await ai(song)).model);
    expect(used).toEqual(['k1', 'k2', 'k3', 'k1']);
    rests.rest('gemini-2', NOW + 1000, 'key-refused');
    used.length = 0;
    for (let i = 0; i < 3; i++) used.push((await ai(song)).model);
    expect(used).toEqual(['k3', 'k1', 'k3']);
  });

  it('moves on from a key whose minute or day is spent, or that is refused', async () => {
    const rests = memoryRests();
    const refused = failing(new UpstreamError('401', false, { why: 'key-refused', until: NOW + 86_400_000 }));
    const ok = answer('k2');
    const ai = inOrder([[{ name: 'gemini-1', translate: refused }, { name: 'gemini-2', translate: ok }]], rests, { clock: () => NOW });
    expect((await ai(song)).model).toBe('k2');
    expect(rests.all.get('gemini-1')).toEqual({ until: NOW + 86_400_000, why: 'key-refused' });
  });

  it('asks the other AI first on a second try, after an unusable answer', async () => {
    const cf = vi.fn<Translate>(async () => ({ translations: ['only', 'two'], input: 1, output: 1, model: 'gemma' }));
    const g = answer('gemini');
    const ai = inOrder([[{ name: 'workers-ai', translate: cf }], [{ name: 'gemini-1', translate: g }]], memoryRests());
    const r = await translateLines(song, ai, [1]);
    expect(r).toMatchObject({ ok: true, model: 'gemini' });
    expect(cf).toHaveBeenCalledTimes(1);
    expect(g.mock.calls[0]![0].attempt).toBe(1);
  });

  it('is busy (the song waits) when every AI rests or is busy, and failed when every one failed', async () => {
    const rests = memoryRests();
    rests.rest('workers-ai', NOW + 1000, 'quota');
    const g = failing(new UpstreamError('503', true));
    const busy = inOrder([[{ name: 'workers-ai', translate: answer('x') }], [{ name: 'gemini-1', translate: g }]], rests, { clock: () => NOW });
    await expect(busy(song)).rejects.toMatchObject({ busy: true });
    const broken = inOrder([[{ name: 'workers-ai', translate: failing(new UpstreamError('bad input')) }]], memoryRests());
    await expect(broken(song)).rejects.toMatchObject({ busy: false });
    // A rest that is over is forgotten: the AI is asked again.
    const later = inOrder([[{ name: 'workers-ai', translate: answer('gemma') }]], rests, { clock: () => NOW + 1000 });
    expect((await later(song)).model).toBe('gemma');
  });

  it('keeps rests in the Durable Object\'s SQLite, so a restart remembers them, and clears old ones', () => {
    const sql = durableSql();
    const store = sqlStore(sql);
    restStore(sql).rest('workers-ai', NOW + 1000, 'quota');
    expect(restStore(sql).restingUntil('workers-ai')).toBe(NOW + 1000);
    expect(restStore(sql).restingUntil('gemini-1')).toBeNull();
    restStore(sql).rest('workers-ai', NOW + 5000, 'quota');
    expect(restStore(sql).restingUntil('workers-ai')).toBe(NOW + 5000);
    store.forget('2026-12-02', 0);
    expect(restStore(sql).restingUntil('workers-ai')).toBeNull();
  });
});
