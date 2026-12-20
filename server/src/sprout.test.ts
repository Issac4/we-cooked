import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadConfig } from './config.js';
import { fitName } from './sprout.js';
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
  const id = (
    await member.post(
      '/api/recipes',
      recipeBody({
        title: '番茄炒蛋',
        ingredients: [
          {
            name: '',
            items: [
              { quantity: 3, unit: '個', name: '雞蛋', note: 'large' },
              { quantity: 1, unit: '個', name: '雞蛋', note: '' },
              { quantity: 15, unit: 'ml', name: '生抽', note: '' },
            ],
          },
        ],
      }),
    )
  ).json.id;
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
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Promise.reject(new TypeError('fetch failed'))),
    );
    expect((await send()).json.error).toMatch(/Could not reach Sprout/);
    const mock = answer(200, ANSWER);
    expect((await send(['gone'])).json.error).toMatch(/plan has changed/);
    expect(mock).not.toHaveBeenCalled();
    expect((await member.post('/api/plan/sprout', { from: 'x', items: [], typed: [] })).status).toBe(400);
  });

  it('refuses a page opened before the week started on another day', async () => {
    const { member } = await setup();
    const mock = answer(200, ANSWER);
    await member.patch('/api/settings', { weekStart: 'sunday' });
    const res = await member.post('/api/plan/sprout', { from: FROM, items: ['雞蛋'], typed: [] });
    expect(res.status).toBe(409);
    expect(res.json.error).toMatch(/week starts on has changed/);
    expect(mock).not.toHaveBeenCalled();
    expect((await member.post('/api/plan/sprout', { from: '2026-11-15', items: ['雞蛋'], typed: [] })).status).toBe(200);
  });

  it('treats a connection that drops during the answer as not reached, and logs why without the key', async () => {
    const { member } = await setup();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const broken = new ReadableStream({
      start(c) {
        c.enqueue(new TextEncoder().encode('{"list":"Ho'));
        c.error(new TypeError('terminated'));
      },
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(broken, { status: 200 })),
    );
    const res = await member.post('/api/plan/sprout', { from: FROM, items: ['雞蛋'], typed: [] });
    expect(res.json.error).toMatch(/Could not reach Sprout.*never adds items twice/);
    answer(500, { error: 'Database is down' });
    await member.post('/api/plan/sprout', { from: FROM, items: ['雞蛋'], typed: [] });
    const logged = warn.mock.calls.map((c) => c.join(' ')).join('\n');
    expect(logged).toMatch(/Send to Sprout failed: TypeError: terminated/);
    expect(logged).toMatch(/HTTP 500: Database is down/);
    expect(logged).not.toContain(KEY);
    warn.mockRestore();
  });

  it('refuses an empty send before asking Sprout', async () => {
    const { member } = await setup();
    const mock = answer(200, ANSWER);
    const res = await member.post('/api/plan/sprout', { from: FROM, items: [], typed: [] });
    expect(res.status).toBe(400);
    expect(mock).not.toHaveBeenCalled();
  });

  it('cuts long names whole, joining any that become the same', async () => {
    const long = '🍰'.repeat(59) + 'x'.repeat(10);
    expect(fitName('Toast')).toBe('Toast');
    expect(fitName(long)).toBe('🍰'.repeat(59) + 'xx');
    expect(fitName('a' + '👩‍👩‍👧'.repeat(30)).length).toBeLessThanOrEqual(120);
    expect(fitName('a' + '👩‍👩‍👧'.repeat(30))).toMatch(/^a(👩‍👩‍👧)+$/u);

    const { member } = await setup();
    const dinner = (await member.get(`/api/plan?from=${FROM}&to=${FROM}`)).json.rows.find((r: any) => r.name === 'Dinner').id as number;
    // Deleting a recipe keeps its title on the plan as text, and titles can be longer than Sprout takes.
    const a = 'Leftover ' + 'cake '.repeat(28) + 'one';
    const b = 'Leftover ' + 'cake '.repeat(28) + 'two';
    for (const [title, date] of [
      [a, '2026-11-19'],
      [b, '2026-11-20'],
    ]) {
      const id = (await member.post('/api/recipes', recipeBody({ title }))).json.id;
      await member.post('/api/plan/entries', { dates: [date], rowId: dinner, recipeId: id });
      expect((await member.del(`/api/recipes/${id}`)).status).toBeLessThan(300);
    }
    const shown = (await member.get(`/api/plan/shopping?from=${FROM}&to=2026-11-22`)).json.typed.map((t: any) => t.name);
    expect(shown).toEqual(expect.arrayContaining([a, b]));
    const mock = answer(200, ANSWER);
    expect((await member.post('/api/plan/sprout', { from: FROM, items: [], typed: [a, b] })).status).toBe(200);
    const sent = JSON.parse(mock.mock.calls[0]![1].body as string);
    expect(sent.typed).toHaveLength(1);
    expect(sent.typed[0].name.length).toBeLessThanOrEqual(120);
    expect(sent.typed[0].slots.map((s: any) => s.date)).toEqual(['2026-11-19', '2026-11-20']);
  });

  it('is off until both settings are there', async () => {
    const { member } = await setup(false);
    expect((await member.get('/api/plan/sprout')).json).toEqual({ url: null });
    expect((await member.post('/api/plan/sprout', { from: FROM, items: ['雞蛋'], typed: [] })).status).toBe(409);

    const read = (SPROUT_URL: string, SPROUT_KEY: string) => loadConfig({ NODE_ENV: 'test', SPROUT_URL, SPROUT_KEY }).sprout;
    expect(read('', '')).toBeNull();
    expect(read(` ${URL_} `, KEY)).toEqual({ url: URL_, key: KEY });
    expect(read('http://localhost:3000/api/connect/items', KEY)).not.toBeNull();
    for (const [url, key] of [
      [URL_, ''],
      ['', KEY],
      ['https://sprout.test', KEY],
      ['http://sprout.test/api/connect/items', KEY],
      [URL_, 'wc_secret'],
    ] as const) {
      expect(() => read(url, key)).toThrow(/SPROUT_/);
    }
    expect(() => read(URL_, 'wc_secret')).not.toThrow(/wc_secret/);
    for (const wrong of ['https://sprout.test/lists/5', `${URL_}?x=1`, `${URL_}#top`, `${URL_}?`, 'https://sprout.test/api/connect/items/extra']) {
      expect(() => read(wrong, KEY)).toThrow(/ending in \/api\/connect\/items/);
    }
    const prod = (SPROUT_URL: string) => loadConfig({ NODE_ENV: 'production', ADMIN_PASSWORD: 'x'.repeat(16), SPROUT_URL, SPROUT_KEY: KEY }).sprout;
    expect(() => prod('http://localhost:3000/api/connect/items')).toThrow(/SPROUT_URL/);
    expect(prod(URL_)).toEqual({ url: URL_, key: KEY });
  });
});
