import { afterEach, describe, expect, it, vi } from 'vitest';
import { logError, safePath } from './log.js';
import { runChores } from './housekeeping.js';
import { makeTestApp } from './test/helpers.js';

/** The JSON lines written to the error log while `fn` runs. */
async function captureErrors(fn: () => unknown): Promise<Record<string, unknown>[]> {
  const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
  try {
    await fn();
    return spy.mock.calls.map((args) => JSON.parse(String(args[0])));
  } finally {
    spy.mockRestore();
  }
}

afterEach(() => vi.restoreAllMocks());

describe('error log', () => {
  it('writes one JSON line with the event, details, message and stack', async () => {
    const [line] = await captureErrors(() => logError('something_failed', new Error('disk full'), { step: 'photos' }));
    expect(line).toMatchObject({ level: 'error', event: 'something_failed', step: 'photos', error: 'disk full' });
    expect(line!.stack).toContain('disk full');
    expect(Number.isNaN(Date.parse(String(line!.time)))).toBe(false);
  });

  it('logs things thrown that are not errors', async () => {
    const [line] = await captureErrors(() => logError('something_failed', 'just a string'));
    expect(line).toMatchObject({ event: 'something_failed', error: 'just a string' });
  });

  it('keeps sign-up, reset and photo tokens out of logged paths', () => {
    expect(safePath('/api/auth/join/Zx81_kq-3nRwYb7Lr2Pq0aTe')).toBe('/api/auth/join/:token');
    expect(safePath('/api/photo-drop/abcdefghijklmnopqrstuv')).toBe('/api/photo-drop/:token');
    expect(safePath('/api/recipes/12/comments')).toBe('/api/recipes/12/comments');
    expect(safePath('/api/plan/history/7')).toBe('/api/plan/history/7');
  });

  it('keeps tokens out even when a pasted link brought extra characters', () => {
    expect(safePath('/api/auth/join/Zx81_kq-3nRwYb7Lr2Pq0aTe.')).toBe('/api/auth/join/:token');
    expect(safePath('/api/auth/reset/Zx81_kq-3nRwYb7Lr2Pq0aTe%20')).toBe('/api/auth/reset/:token');
    expect(safePath('/api/photo-drop/abcdefghijklmnopqrstuv)')).toBe('/api/photo-drop/:token');
    // Short or odd tokens after a secret route are hidden too; a long random part anywhere is hidden.
    expect(safePath('/api/auth/join/abc')).toBe('/api/auth/join/:token');
    expect(safePath('/api/me/sessions/"Zx81_kq-3nRwYb7Lr2"')).toBe('/api/me/sessions/:token');
    expect(safePath('/api/auth/join')).toBe('/api/auth/join');
  });

  it('records a request that failed on the server: method, path, status, error', async () => {
    const { app, db } = makeTestApp();
    db.$client.close(); // every database call now throws
    const lines = await captureErrors(async () => {
      const res = await app.request('https://wecooked.test/api/auth/join/Zx81_kq-3nRwYb7Lr2Pq0aTe?x=1');
      expect(res.status).toBe(500);
      expect(await res.json()).toEqual({ error: 'Something went wrong on the server' });
    });
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ level: 'error', event: 'request_failed', method: 'GET', path: '/api/auth/join/:token', status: 500 });
    expect(String(lines[0]!.error)).toMatch(/database/i);
    expect(JSON.stringify(lines[0])).not.toContain('Zx81');
  });

  it('does not log answers that are the visitor’s mistake', async () => {
    const { app } = makeTestApp();
    const lines = await captureErrors(async () => {
      expect((await app.request('https://wecooked.test/api/recipes/999')).status).toBe(404);
    });
    expect(lines).toEqual([]);
  });
});

describe('housekeeping', () => {
  it('logs a chore that fails and still does the rest', async () => {
    const done: string[] = [];
    const lines = await captureErrors(() =>
      runChores([
        { name: 'sessions', run: () => done.push('sessions') },
        {
          name: 'trash',
          run: () => {
            throw new Error('locked');
          },
        },
        {
          name: 'photos',
          run: async () => {
            done.push('photos');
          },
        },
      ]),
    );
    expect(done).toEqual(['sessions', 'photos']);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ event: 'housekeeping_failed', chore: 'trash', error: 'locked' });
  });
});
