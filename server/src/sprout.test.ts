import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadConfig } from './config.js';
import { createMember, makeTestApp, recipeBody } from './test/helpers.js';

const URL_ = 'https://sprout.test/api/connect/items';
const KEY = 'sprout_' + 'a'.repeat(43);
const FROM = '2026-11-16';
const ANSWER = { ok: true, list: 'Home', added: 2, updated: 0, unchanged: 0, removed: 0 };

async function setup(connected = true) {
  const t = makeTestApp();
  if (connected) t.config.sprout = { url: URL_, key: KEY };
  const { member } = await createMember(t.app, 'Issac');
  const dinner = (await member.get(`/api/plan?from=${FROM}&to=${FROM}`)).json.rows.find((r: any) => r.name === 'Dinner').id as number;
  const id = (await member.post('/api/recipes', recipeBody({
    title: '番茄炒蛋',
    ingredients: [{ name: '', items: [{ quantity: 3, unit: '個', name: '雞蛋', note: 'large' }, { quantity: 1, unit: '個', name: '雞蛋', note: '' }, { quantity: 15, unit: 'ml', name: '生抽', note: '' }] }],
  }))).json.id;
  await member.post('/api/plan/entries', { dates: ['2026-11-17'], rowId: dinner, recipeId: id });
  await member.post('/api/plan/entries', { dates: ['2026-11-18'], rowId: dinner, text: '菜' });
  return { ...t, member };
}

const answer = (status: number, body: unknown) => {
  const mock = vi.fn(async (_url: string, _init: RequestInit) => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status }));
  vi.stubGlobal('fetch', mock);
  return mock;
};

afterEach(() => vi.unstubAllGlobals());

describe('send to Sprout', () => {
  it('sends only the ticked items, with every meal and amount', async () => {
    const { member } = await setup();
    const mock = answer(200, ANSWER);
    const res = await member.post('/api/plan/sprout', { from: FROM, items: ['雞蛋', 'not on the plan'], typed: ['菜'] });
    expect(res.status).toBe(200);
    expect(res.json).toEqual({ list: 'Home', added: 2, updated: 0, unchanged: 0, removed: 0 });
    expect(mock).toHaveBeenCalledTimes(1);
    const [url, init] = mock.mock.calls[0]!;
    expect(url).toBe(URL_);
    expect(init.redirect).toBe('error');
    expect((init.headers as Record<string, string>).authorization).toBe(`Bearer ${KEY}`);
    expect(JSON.parse(init.body as string)).toEqual({
      batch: FROM,
      items: [{ name: '雞蛋', optional: false, uses: [{ date: '2026-11-17', row: 'Dinner', title: '番茄炒蛋', amount: '3 個 + 1 個' }] }],
      typed: [{ name: '菜', slots: [{ date: '2026-11-18', row: 'Dinner' }] }],
    });
  });

  it('is for signed-in people only, and never shows the key', async () => {
    const { app, member } = await setup();
    const mock = answer(200, ANSWER);
    const status = await member.get('/api/plan/sprout');
    expect(status.json).toEqual({ url: 'https://sprout.test' });
    const key = (await member.post('/api/me/keys', { name: 'Agent', scope: 'write' })).json;
    const token = JSON.stringify(key).match(/wc_[\w-]{20,}/)![0];
    const send = (headers: Record<string, string>) =>
      app.request('/api/plan/sprout', { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify({ from: FROM, items: ['雞蛋'], typed: [] }) });
    expect((await send({ authorization: `Bearer ${token}` })).status).toBe(403);
    expect((await send({})).status).toBe(401);
    expect(mock).not.toHaveBeenCalled();
  });

  it('explains what went wrong', async () => {
    const { member } = await setup();
    const send = (items = ['雞蛋']) => member.post('/api/plan/sprout', { from: FROM, items, typed: [] });
    const cases: [number, unknown, RegExp][] = [
      [401, { error: 'no' }, /did not accept the key/],
      [429, {}, /too many requests/],
      [400, { error: 'Send up to 200 items at a time' }, /Sprout said: Send up to 200/],
      [500, '<html>', /could not take the list/],
      [200, '<html>', /could not take the list/],
    ];
    for (const [status, body, message] of cases) {
      answer(status, body);
      const res = await send();
      expect(res.status).toBe(409);
      expect(res.json.error).toMatch(message);
      expect(res.json.error).not.toContain(KEY);
    }
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new TypeError('fetch failed'))));
    expect((await send()).json.error).toMatch(/Could not reach Sprout/);
    const mock = answer(200, ANSWER);
    expect((await send(['gone'])).json.error).toMatch(/plan has changed/);
    expect(mock).not.toHaveBeenCalled();
    expect((await member.post('/api/plan/sprout', { from: 'x', items: [], typed: [] })).status).toBe(400);
  });

  it('is off until both settings are there', async () => {
    const { member } = await setup(false);
    expect((await member.get('/api/plan/sprout')).json).toEqual({ url: null });
    expect((await member.post('/api/plan/sprout', { from: FROM, items: ['雞蛋'], typed: [] })).status).toBe(409);

    const read = (SPROUT_URL: string, SPROUT_KEY: string) => loadConfig({ NODE_ENV: 'test', SPROUT_URL, SPROUT_KEY }).sprout;
    expect(read('', '')).toBeNull();
    expect(read(` ${URL_} `, KEY)).toEqual({ url: URL_, key: KEY });
    expect(read('http://localhost:3000/api/connect/items', KEY)).not.toBeNull();
    for (const [url, key] of [[URL_, ''], ['', KEY], ['https://sprout.test', KEY], ['http://sprout.test/api/connect/items', KEY], [URL_, 'wc_secret']] as const) {
      expect(() => read(url, key)).toThrow(/SPROUT_/);
    }
    expect(() => read(URL_, 'wc_secret')).not.toThrow(/wc_secret/);
  });
});
