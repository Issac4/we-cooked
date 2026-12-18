import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from './app.js';
import * as crypto from './auth/crypto.js';
import { loadConfig } from './config.js';
import { createPhotoDrop } from './photos/photo-drop.js';
import { ADMIN_PASSWORD, Client, createMember, makeTestApp, recipeBody } from './test/helpers.js';

vi.mock('./auth/crypto.js', async (original) => {
  const real = await original<typeof import('./auth/crypto.js')>();
  return { ...real, hashPassword: vi.fn(real.hashPassword) };
});

afterEach(() => vi.mocked(crypto.hashPassword).mockClear());

describe('API keys can never delete anything', () => {
  async function setup() {
    const { app, db } = makeTestApp();
    const { member } = await createMember(app, 'Issac');
    const key = (await member.post('/api/me/keys', { name: 'Claude', scope: 'write' })).json.key as string;
    const asKey = (method: string, url: string, body?: unknown) => new Client(app).request(method, url, body, { authorization: `Bearer ${key}` });
    return { app, db, member, asKey };
  }

  it('refuses every route that removes something, and the member still can', async () => {
    const { member, asKey } = await setup();
    const recipe = (await member.post('/api/recipes', recipeBody())).json.id;
    const note = (await member.post(`/api/recipes/${recipe}/comments`, { body: 'Nice' })).json.id;
    const place = (await member.post('/api/places', { name: 'Pizza Hut' })).json.id;
    const other = (await member.post('/api/places', { name: 'Dim Sum House' })).json.id;
    const collection = (await member.post('/api/collections', { name: 'Weeknight' })).json.id;
    await member.post(`/api/collections/${collection}/recipes`, { recipeIds: [recipe] });
    const plan = (await member.get('/api/plan?from=2026-12-14&to=2026-12-20')).json;
    const entry = (await member.post('/api/plan/entries', { dates: ['2026-12-16'], rowId: plan.rows[0].id, text: 'Toast' })).json[0].id;
    const event = await member.post('/api/plan/events', { name: 'Trip', from: '2026-12-16', to: '2026-12-17' });
    expect(event.status).toBe(201);

    const routes: Array<[string, string, unknown?]> = [
      ['POST', `/api/places/${place}/merge`, { into: other }],
      ['DELETE', `/api/places/${other}`],
      ['DELETE', `/api/comments/${note}`],
      ['DELETE', `/api/plan/entries/${entry}`],
      ['DELETE', `/api/plan/events/${event.json.id}`],
      ['DELETE', `/api/collections/${collection}/recipes/${recipe}`],
      ['PUT', '/api/plan/staples', { name: '生抽', staple: false }],
    ];
    for (const [method, url, body] of routes) expect((await asKey(method, url, body)).status, `${method} ${url}`).toBe(403);
    expect((await member.get('/api/places')).json).toHaveLength(2);
    for (const [method, url, body] of routes) expect((await member.request(method, url, body)).status, `${method} ${url}`).toBe(200);
  });

  it('treats a key with an unknown scope as read-only', async () => {
    const { db, asKey } = await setup();
    expect((await asKey('POST', '/api/recipes', recipeBody())).status).toBe(201);
    // The database refuses unknown scopes now; switch that off to check the code's own fallback too.
    db.$client.pragma('ignore_check_constraints = ON');
    db.$client.prepare("update api_keys set scope = 'something-else'").run();
    db.$client.pragma('ignore_check_constraints = OFF');
    expect((await asKey('POST', '/api/recipes', recipeBody({ title: 'Other' }))).status).toBe(403);
    expect((await asKey('GET', '/api/recipes')).status).toBe(200);
  });
});

describe('invite and reset links', () => {
  it('does no password work for a link that does not exist', async () => {
    const { app } = makeTestApp();
    const visitor = new Client(app);
    expect((await visitor.post('/api/auth/join', { token: 'made-up', username: 'Stranger', password: 'password-123' })).status).toBe(410);
    expect((await visitor.post('/api/auth/reset', { token: 'made-up', password: 'password-123' })).status).toBe(410);
    expect(crypto.hashPassword).not.toHaveBeenCalled();
  });

  it('does no password work when the username is taken, and the link still works', async () => {
    const { app } = makeTestApp();
    const { admin } = await createMember(app, 'Sam');
    const token = (await admin.post('/api/admin/invites')).json.url.split('/join/')[1];
    vi.mocked(crypto.hashPassword).mockClear();
    const visitor = new Client(app);
    expect((await visitor.post('/api/auth/join', { token, username: 'SAM', password: 'password-123' })).status).toBe(409);
    expect(crypto.hashPassword).not.toHaveBeenCalled();
    expect((await visitor.post('/api/auth/join', { token, username: 'Beth', password: 'password-123' })).status).toBe(201);
  });

  it('blocks an address that keeps guessing links', async () => {
    const { app } = makeTestApp();
    const visitor = new Client(app);
    for (let i = 0; i < 30; i++) expect((await visitor.post('/api/auth/reset', { token: `guess-${i}`, password: 'password-123' })).status).toBe(410);
    expect((await visitor.post('/api/auth/reset', { token: 'guess', password: 'password-123' })).status).toBe(429);
    expect((await visitor.post('/api/auth/join', { token: 'guess', username: 'Stranger', password: 'password-123' })).status).toBe(429);
  });
});

describe('signing in', () => {
  it('tries no more than 10 passwords for a username, even when all are sent at once', async () => {
    const { app } = makeTestApp();
    await createMember(app, 'Issac');
    const tries = await Promise.all(Array.from({ length: 25 }, (_, i) => new Client(app).post('/api/auth/login', { username: 'Issac', password: `wrong-${i}` })));
    expect(tries.filter((r) => r.status === 401)).toHaveLength(10);
    expect(tries.filter((r) => r.status === 429)).toHaveLength(15);
  });

  it('does not count right passwords', async () => {
    const { app } = makeTestApp();
    await createMember(app, 'Issac', 'correct-horse');
    for (let i = 0; i < 35; i++) expect((await new Client(app).post('/api/auth/login', { username: 'Issac', password: 'correct-horse' })).status).toBe(200);
  });

  it('refuses a password longer than any real one', async () => {
    const { app } = makeTestApp();
    const res = await new Client(app).post('/api/auth/login', { username: 'Issac', password: 'x'.repeat(201) });
    expect(res.status).toBe(400);
  });
});

describe('TRUST_PROXY', () => {
  /** Six wrong admin passwords, each claiming to come from a different address; the limit is 5 per address. */
  async function sixTries(env: Record<string, string>, header: string) {
    const { app } = makeTestApp(env);
    let last = 0;
    for (let i = 1; i <= 6; i++) last = (await new Client(app).request('POST', '/api/admin/unlock', { password: 'wrong' }, { [header]: `203.0.113.${i}` })).status;
    return last;
  }

  it('ignores claimed addresses unless it is on', async () => {
    expect(await sixTries({}, 'cf-connecting-ip')).toBe(429);
    expect(await sixTries({}, 'x-forwarded-for')).toBe(429);
    expect(await sixTries({ TRUST_PROXY: 'true' }, 'cf-connecting-ip')).toBe(401);
    expect(await sixTries({ TRUST_PROXY: 'x-forwarded-for' }, 'x-forwarded-for')).toBe(401);
  });

  it('believes only the header of the chosen proxy; the other one may be made up', async () => {
    expect(await sixTries({ TRUST_PROXY: 'true' }, 'x-forwarded-for')).toBe(429);
    expect(await sixTries({ TRUST_PROXY: 'x-forwarded-for' }, 'cf-connecting-ip')).toBe(429);
  });

  it('uses the address the proxy added, not the ones the visitor sent', async () => {
    const { app } = makeTestApp({ TRUST_PROXY: 'x-forwarded-for' });
    let last = 0;
    for (let i = 1; i <= 6; i++) {
      last = (await new Client(app).request('POST', '/api/admin/unlock', { password: 'wrong' }, { 'x-forwarded-for': `203.0.113.${i}, 198.51.100.7` })).status;
    }
    expect(last).toBe(429);
  });
});

describe('requests from other sites', () => {
  const production = { NODE_ENV: 'production' };
  const login = { username: 'a', password: 'b' };

  it.each([
    ['https://wecooked.test', 401], // let through; the password is wrong
    ['http://wecooked.test', 403],
    ['https://wecooked.test:8443', 403],
    ['https://evil.example', 403],
    ['null', 403],
  ])('origin %s → %i', async (origin, status) => {
    const { app } = makeTestApp(production);
    expect((await new Client(app, origin).post('/api/auth/login', login)).status).toBe(status);
  });

  it('does not take the Host header as proof in production', async () => {
    const { app } = makeTestApp(production);
    const res = await new Client(app).request('POST', '/api/auth/login', login, { host: 'evil.example', origin: 'https://evil.example' });
    expect(res.status).toBe(403);
  });

  it('a signed-in write must say where it comes from', async () => {
    const { app } = makeTestApp(production);
    const { member, admin } = await createMember(app, 'Issac');
    const send = (who: Client, url: string, headers: Record<string, string>) =>
      app.request(`https://wecooked.test${url}`, {
        method: 'POST',
        headers: { cookie: [...who.cookies].map(([k, v]) => `${k}=${v}`).join('; '), 'content-type': 'application/json', ...headers },
        body: JSON.stringify(recipeBody()),
      });
    expect((await send(member, '/api/recipes', {})).status).toBe(403);
    expect((await send(admin, '/api/admin/invites', {})).status).toBe(403);
    expect((await send(member, '/api/recipes', { 'sec-fetch-site': 'cross-site' })).status).toBe(403);
    expect((await send(member, '/api/recipes', { 'sec-fetch-site': 'same-origin' })).status).toBe(201);
    expect((await send(member, '/api/recipes', { origin: 'https://wecooked.test' })).status).toBe(201);
  });

  it('API keys need no origin', async () => {
    const { app } = makeTestApp(production);
    const { member } = await createMember(app, 'Issac');
    const key = (await member.post('/api/me/keys', { name: 'Claude', scope: 'write' })).json.key as string;
    const res = await app.request('https://wecooked.test/api/recipes', {
      method: 'POST',
      headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
      body: JSON.stringify(recipeBody()),
    });
    expect(res.status).toBe(201);
  });
});

describe('request size', () => {
  const big = 'x'.repeat(1024 * 1024 + 1);

  it('refuses more than 1 MB of data, on the API and for agents', async () => {
    const { app } = makeTestApp();
    const { member } = await createMember(app, 'Issac');
    const key = (await member.post('/api/me/keys', { name: 'Claude', scope: 'write' })).json.key as string;
    expect((await member.post('/api/recipes', recipeBody({ description: big }))).status).toBe(413);
    const res = await app.request('https://wecooked.test/mcp', {
      method: 'POST',
      headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
      body: JSON.stringify({ big }),
    });
    expect(res.status).toBe(413);
  });

  it('also when the sender does not say how big it is', async () => {
    const { app } = makeTestApp();
    const body = new Blob([JSON.stringify({ username: big, password: 'x' })]).stream();
    const res = await app.request('https://wecooked.test/api/auth/login', {
      method: 'POST',
      headers: { origin: 'https://wecooked.test', 'transfer-encoding': 'chunked' },
      body,
      duplex: 'half',
    } as RequestInit);
    expect(res.status).toBe(413);
  });

  it('still lets larger photos through to the photo check', async () => {
    const { app } = makeTestApp();
    const { member, id } = await createMember(app, 'Issac');
    const recipe = (await member.post('/api/recipes', recipeBody())).json.id;
    const { token } = createPhotoDrop(recipe, { userId: id, apiKeyName: 'Claude' });
    for (const url of ['/api/uploads', `/api/photo-drop/${token}`]) {
      const res = await member.upload(url, new Uint8Array(2 * 1024 * 1024));
      expect(res.status, url).toBe(400);
      expect(res.json.error, url).toMatch(/not a photo/);
    }
  });
});

describe('notes on a recipe in Trash', () => {
  it('are hidden, and come back when it is restored', async () => {
    const { app } = makeTestApp();
    const { member } = await createMember(app, 'Issac');
    const guest = new Client(app);
    const { id } = (await member.post('/api/recipes', recipeBody())).json;
    await member.post(`/api/recipes/${id}/comments`, { body: 'Too salty' });
    await member.del(`/api/recipes/${id}`);
    expect((await guest.get(`/api/recipes/${id}/comments`)).status).toBe(404);
    expect((await member.get(`/api/recipes/${id}/comments`)).status).toBe(404);
    expect((await guest.get('/api/recipes/9999/comments')).status).toBe(404);
    await member.post(`/api/trash/${id}/restore`);
    expect((await guest.get(`/api/recipes/${id}/comments`)).json).toHaveLength(1);
  });
});

describe('share previews', () => {
  it('shows $ signs in a title as they are', async () => {
    const { config, db } = makeTestApp();
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wecooked-web-'));
    fs.writeFileSync(path.join(dir, 'index.html'), '<!doctype html><html><head><meta charset="utf-8"><title>We Cooked</title></head><body></body></html>');
    const app = createApp({ config: { ...config, webDir: dir }, db });
    fs.rmSync(dir, { recursive: true, force: true });
    const { member } = await createMember(app, 'Issac');
    const { id } = (await member.post('/api/recipes', recipeBody({ title: 'Cheap $` $$ $& eats', otherName: '' }))).json;
    const html = await (await app.request(`/recipes/${id}`)).text();
    expect(html).toContain('<meta property="og:title" content="Cheap $` $$ $&amp; eats" />');
    expect(html.match(/<head>/g)).toHaveLength(1);
    expect(html.match(/<\/head>/g)).toHaveLength(1);
  });
});

describe('settings checked at startup', () => {
  const load = (env: Record<string, string>) => loadConfig({ ADMIN_PASSWORD, ...env });

  it('PUBLIC_URL must be a plain web address', () => {
    expect(load({ PUBLIC_URL: 'https://WeCooked.test/' }).publicUrl).toBe('https://wecooked.test');
    expect(load({ PUBLIC_URL: '' }).publicUrl).toBe('http://localhost:8000');
    for (const bad of ['wecooked.test', 'ftp://wecooked.test', 'https://wecooked.test/app', 'https://a:b@wecooked.test']) {
      expect(() => load({ PUBLIC_URL: bad }), bad).toThrow(/PUBLIC_URL/);
    }
  });

  it('PORT must be a port number', () => {
    expect(load({ PORT: '9000' })).toMatchObject({ port: 9000, publicUrl: 'http://localhost:9000' });
    expect(load({ PORT: '' }).port).toBe(8000);
    for (const bad of ['abc', '0', '70000', '80.5']) expect(() => load({ PORT: bad }), bad).toThrow(/PORT/);
  });

  it('TRUST_PROXY is off unless turned on, and typos are refused', () => {
    expect(load({}).trustProxy).toBe(false);
    expect(load({ TRUST_PROXY: 'false' }).trustProxy).toBe(false);
    expect(load({ TRUST_PROXY: 'true' }).trustProxy).toBe('cloudflare');
    expect(load({ TRUST_PROXY: 'cloudflare' }).trustProxy).toBe('cloudflare');
    expect(load({ TRUST_PROXY: 'x-forwarded-for' }).trustProxy).toBe('x-forwarded-for');
    expect(() => load({ TRUST_PROXY: 'ture' })).toThrow(/TRUST_PROXY/);
  });

  it('warns when the site looks proxied but TRUST_PROXY is not set', () => {
    const env = { NODE_ENV: 'production', PUBLIC_URL: 'https://wecooked.test' };
    expect(load(env).warnings.join()).toMatch(/TRUST_PROXY/);
    expect(load({ ...env, TRUST_PROXY: 'true' }).warnings).toEqual([]);
    expect(load({ ...env, TRUST_PROXY: 'false' }).warnings).toEqual([]);
  });
});
