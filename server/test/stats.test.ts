// The server's counts (src/stats.ts): what goes into each Analytics Engine data point.
import { describe, expect, it, vi } from 'vitest';
import { analytics, languageOf } from '../src/stats';

describe('the data points', () => {
  it('put the kind, the outcome, the route and the languages in fixed columns, and the numbers after', () => {
    const writeDataPoint = vi.fn();
    analytics({ writeDataPoint })({ kind: 'request', what: 'db', route: 'translate', language: 'ko-KR', target: 'zh-CN', lines: 40, ms: 12 });
    analytics({ writeDataPoint })({ kind: 'request', what: 'upstream-failed', route: 'lyrics', ms: 9, why: 'search http 503' });
    analytics({ writeDataPoint })({ kind: 'backlog', what: 'translated', language: null, target: 'en', lines: 30, input: 900, output: 450, model: 'gemini-3.1-flash-lite' });
    analytics({ writeDataPoint })({ kind: 'provider', what: 'key-refused', model: 'gemini-3' });
    expect(writeDataPoint.mock.calls).toEqual([
      [{ indexes: ['request'], blobs: ['request', 'db', 'translate', 'ko', 'zh-CN', '', ''], doubles: [40, 12, 0, 0] }],
      [{ indexes: ['request'], blobs: ['request', 'upstream-failed', 'lyrics', 'unknown', '', '', 'search http 503'], doubles: [0, 9, 0, 0] }],
      [{ indexes: ['backlog'], blobs: ['backlog', 'translated', '', 'unknown', 'en', 'gemini-3.1-flash-lite', ''], doubles: [30, 0, 900, 450] }],
      [{ indexes: ['provider'], blobs: ['provider', 'key-refused', '', 'unknown', '', 'gemini-3', ''], doubles: [0, 0, 0, 0] }],
    ]);
  });

  it('count a language by its primary subtag, and keep out anything that is not a language tag', () => {
    expect(languageOf('zh-Hant')).toBe('zh');
    expect(languageOf(undefined)).toBe('unknown');
    expect(languageOf('!!')).toBe('unknown');
    const writeDataPoint = vi.fn();
    analytics({ writeDataPoint })({ kind: 'request', what: 'refused', target: 'en<script>' });
    expect(writeDataPoint.mock.calls[0]![0].blobs[4]).toBe('');
  });

  it('do nothing without the dataset, and never throw', () => {
    expect(() => analytics(undefined)({ kind: 'request', what: 'db' })).not.toThrow();
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(() => analytics({ writeDataPoint: () => { throw new Error('full'); } })({ kind: 'request', what: 'db' })).not.toThrow();
    expect(err).toHaveBeenCalledWith('stats: full');
    err.mockRestore();
  });
});
