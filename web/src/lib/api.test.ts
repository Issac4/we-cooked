import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { api, ApiError, fieldError, formError, onSignedOut } from './api';

function answer(status: number, body: string, contentType = 'application/json') {
  // A new Response each call: a body can only be read once.
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(body, { status, headers: { 'content-type': contentType } }));
}

afterEach(() => onSignedOut(() => {}));

describe('api', () => {
  it('returns the parsed answer', async () => {
    answer(200, JSON.stringify({ n: 3 }));
    expect(await api.get('/x', z.object({ n: z.number() }))).toEqual({ n: 3 });
  });

  it('turns a page that is not JSON (a proxy error page) into a clear message', async () => {
    answer(502, '<html>Bad gateway</html>', 'text/html');
    const err = (await api.get('/recipes').catch((e: unknown) => e)) as ApiError;
    expect(err).toBeInstanceOf(ApiError);
    expect(err.status).toBe(502);
    expect(err.message).toBe('The server did not answer properly (502). Try again in a moment.');
  });

  it('keeps the server’s message and field errors', async () => {
    answer(400, JSON.stringify({ error: 'Please check the highlighted fields', fields: { title: 'Give it a name' } }));
    const err = await api.post('/recipes', {}).catch((e) => e);
    expect(err).toMatchObject({ status: 400, message: 'Please check the highlighted fields' });
    expect(fieldError(err, 'title')).toBe('Give it a name');
    expect(formError(err)).toBeUndefined();
  });

  it('accepts an empty answer', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 204 }));
    expect(await api.del('/recipes/1')).toBeUndefined();
  });

  it('a lost connection says so', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'));
    const err = await api.get('/recipes').catch((e) => e);
    expect(err).toMatchObject({ status: 0, message: 'Cannot reach the server. Check your connection and try again.' });
  });

  it('reports a lost sign-in, but not a wrong password or the admin lock', async () => {
    const signedOut = vi.fn();
    onSignedOut(signedOut);
    answer(401, JSON.stringify({ error: 'Sign in first' }));
    const failed = (p: Promise<unknown>) =>
      p.then(
        () => null,
        (e: unknown) => e as ApiError,
      );
    expect(await failed(api.get('/plan'))).toMatchObject({ status: 401, message: 'Sign in first' });
    expect(signedOut).toHaveBeenCalledTimes(1);
    for (const err of [await failed(api.post('/auth/login', {})), await failed(api.get('/admin/members'))]) {
      expect(err).toBeInstanceOf(ApiError);
      expect(err).toMatchObject({ status: 401, message: 'Sign in first' });
    }
    expect(signedOut).toHaveBeenCalledTimes(1);
  });

  it('passes the abort signal on, and a cancelled request is not a lost connection', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init!.signal!.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
        }),
    );
    const controller = new AbortController();
    const pending = api.get('/recipes?q=chi', undefined, { signal: controller.signal });
    expect(fetch.mock.calls[0]![1]!.signal).toBe(controller.signal);
    controller.abort();
    const err = (await pending.catch((e: unknown) => e)) as Error;
    expect(err).not.toBeInstanceOf(ApiError);
    expect(err.name).toBe('AbortError');
  });
});
