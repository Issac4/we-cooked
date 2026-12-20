import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseQuantity } from '@wecooked/shared';
import { createPhotoDrop } from './photos/photo-drop.js';
import { useAsCover } from './photos/cover.js';
import { cleanOrphanUploads, saveImage } from './uploads/service.js';
import { Client, createMember, makeTestApp, recipeBody } from './test/helpers.js';

const WEEK = 'from=2026-11-16&to=2026-11-22';
const photo = () =>
  sharp({ create: { width: 3000, height: 2000, channels: 3, background: '#c86' } })
    .jpeg()
    .toBuffer();
const uploadCount = (db: ReturnType<typeof makeTestApp>['db']) => (db.$client.prepare('select count(*) n from uploads').get() as { n: number }).n;
const filesIn = (dir: string) => (fs.existsSync(path.join(dir, 'uploads')) ? fs.readdirSync(path.join(dir, 'uploads')) : []);

async function planSetup() {
  const t = makeTestApp();
  const { member, admin } = await createMember(t.app, 'Issac');
  const view = (await member.get(`/api/plan?${WEEK}`)).json;
  const dinner = view.rows.find((r: any) => r.name === 'Dinner').id as number;
  return { ...t, member, admin, dinner };
}

afterEach(() => vi.restoreAllMocks());

describe('photo upload links', () => {
  function send(app: ReturnType<typeof makeTestApp>['app'], token: string, data: Buffer) {
    const form = new FormData();
    form.set('file', new File([new Uint8Array(data)], 'photo.jpg', { type: 'image/jpeg' }));
    return app.request(`/api/photo-drop/${token}`, { method: 'POST', body: form });
  }

  it('saves only one photo when the same link is used twice at once', async () => {
    const { app, db, config } = makeTestApp();
    const { member, id } = await createMember(app, 'Issac');
    const recipe = (await member.post('/api/recipes', recipeBody())).json.id;
    const { token } = createPhotoDrop(recipe, { userId: id, apiKeyName: 'Claude' });
    const data = await photo();
    const statuses = (await Promise.all([send(app, token, data), send(app, token, data)])).map((r) => r.status).sort();
    expect(statuses).toEqual([200, 409]);
    expect(uploadCount(db)).toBe(1);
    expect(filesIn(config.dataDir)).toHaveLength(2); // one photo and its thumbnail
  });

  it('removes the saved photo when the recipe went to the Trash meanwhile', async () => {
    const { app, db, config } = makeTestApp();
    const { member, id } = await createMember(app, 'Issac');
    const recipe = (await member.post('/api/recipes', recipeBody())).json.id;
    const { token } = createPhotoDrop(recipe, { userId: id, apiKeyName: 'Claude' });
    await member.del(`/api/recipes/${recipe}`);
    expect((await send(app, token, await photo())).status).toBe(404);
    expect(uploadCount(db)).toBe(0);
    expect(filesIn(config.dataDir)).toEqual([]);
  });
});

describe('saving photos', () => {
  it('leaves no files behind when the database refuses the photo', async () => {
    const { db, config } = makeTestApp();
    // No member 999: the photo's "uploaded by" link fails.
    await expect(saveImage(db, config.dataDir, await photo(), 999)).rejects.toThrow();
    expect(filesIn(config.dataDir)).toEqual([]);
  });

  it('still makes a 1600px photo and a 640px thumbnail', async () => {
    const { app, db, config } = makeTestApp();
    const { id } = await createMember(app, 'Issac');
    const saved = await saveImage(db, config.dataDir, await photo(), id);
    expect(saved).toMatchObject({ width: 1600, height: 1067 });
    const thumb = await sharp(path.join(config.dataDir, 'uploads', `${saved.id}-thumb.webp`)).metadata();
    expect([thumb.width, thumb.height, thumb.format]).toEqual([640, 427, 'webp']);
  });

  it('never removes a photo that a recipe started using during the cleanup', async () => {
    const { app, db, config } = makeTestApp();
    const { member } = await createMember(app, 'Issac');
    const first = (await member.upload('/api/uploads', await photo())).json.id;
    const second = (await member.upload('/api/uploads', await photo())).json.id;
    const recipe = (await member.post('/api/recipes', recipeBody())).json.id;
    db.$client.prepare('update uploads set created_at = ?').run(Date.now() - 2 * 86_400_000);

    // While the cleanup removes one photo's files, someone saves the recipe with the other photo.
    const rm = fsp.rm;
    let attached = false;
    vi.spyOn(fsp, 'rm').mockImplementation(async (...args) => {
      if (!attached) {
        attached = true;
        const removing = path.basename(String(args[0])).replace(/(-thumb)?\.webp$/, '');
        db.$client.prepare('update recipes set cover_photo = ? where id = ?').run(removing === first ? second : first, recipe);
      }
      return rm(...args);
    });
    expect(await cleanOrphanUploads(db, config.dataDir)).toBe(1);
    const cover = (await member.get(`/api/recipes/${recipe}`)).json.coverPhoto as string;
    expect([first, second]).toContain(cover);
    expect(fs.existsSync(path.join(config.dataDir, 'uploads', `${cover}.webp`))).toBe(true);
    expect(uploadCount(db)).toBe(1);
  });

  it('removes a new photo again when its recipe went to the Trash in the meantime', async () => {
    const { app, db, config } = makeTestApp();
    const { member, id } = await createMember(app, 'Issac');
    const recipe = (await member.post('/api/recipes', recipeBody())).json.id;
    const saved = await saveImage(db, config.dataDir, await photo(), id);
    await member.del(`/api/recipes/${recipe}`);
    await expect(useAsCover(db, config.dataDir, recipe, saved.id, { userId: id, apiKeyName: 'Claude' })).rejects.toMatchObject({ status: 404 });
    expect(uploadCount(db)).toBe(0);
    expect(filesIn(config.dataDir)).toEqual([]);
  });
});

describe('meal plan checks', () => {
  it('refuses to restore a meal that is both a recipe and a restaurant', async () => {
    const { member, dinner } = await planSetup();
    const recipeId = (await member.post('/api/recipes', recipeBody())).json.id;
    const placeId = (await member.post('/api/places', { name: 'Pizza Hut' })).json.id;
    const res = await member.post('/api/plan/entries/restore', { date: '2026-11-16', rowId: dinner, position: 0, recipeId, placeId, label: 'x' });
    expect(res.status).toBe(400);
    expect((await member.get(`/api/plan?${WEEK}`)).json.entries).toEqual([]);
  });

  it('refuses a made-up "today" in recipe history instead of failing', async () => {
    const { member } = await planSetup();
    const recipeId = (await member.post('/api/recipes', recipeBody())).json.id;
    expect((await member.get(`/api/plan/history/${recipeId}?today=bad`)).status).toBe(400);
    expect((await member.get(`/api/plan/history/${recipeId}?today=2026-11-16`)).status).toBe(200);
  });

  it('copies a recipe in the Trash as plain text, linked again if it comes back, like the original week', async () => {
    const { member, dinner } = await planSetup();
    const kept = (await member.post('/api/recipes', recipeBody({ title: 'Congee' }))).json.id;
    const trashed = (await member.post('/api/recipes', recipeBody({ title: 'Soy Sauce Chicken' }))).json.id;
    await member.post('/api/plan/entries', { dates: ['2026-11-16'], rowId: dinner, recipeId: kept });
    await member.post('/api/plan/entries', { dates: ['2026-11-17'], rowId: dinner, recipeId: trashed });
    await member.del(`/api/recipes/${trashed}`);

    expect((await member.post('/api/plan/copy-week', { from: '2026-11-16', to: '2026-11-23' })).json).toEqual({ copied: 2 });
    const week = async (from: string, to: string) => (await member.get(`/api/plan?from=${from}&to=${to}`)).json.entries.map((e: any) => [e.label, e.recipeId]);
    expect(await week('2026-11-23', '2026-11-29')).toEqual([
      ['Congee', kept],
      ['Soy Sauce Chicken', null],
    ]);
    expect((await member.post(`/api/trash/${trashed}/restore`)).status).toBe(200);
    expect(await week('2026-11-16', '2026-11-22')).toEqual([
      ['Congee', kept],
      ['Soy Sauce Chicken', trashed],
    ]);
    expect(await week('2026-11-23', '2026-11-29')).toEqual(await week('2026-11-16', '2026-11-22'));
  });

  it('lets a meal whose recipe is in the Trash be marked as eating out, like any plain-text meal', async () => {
    const { member, dinner } = await planSetup();
    const recipe = (await member.post('/api/recipes', recipeBody({ title: 'Soy Sauce Chicken' }))).json.id;
    await member.post('/api/plan/entries', { dates: ['2026-11-17'], rowId: dinner, recipeId: recipe });
    await member.del(`/api/recipes/${recipe}`);
    const entry = (await member.get(`/api/plan?${WEEK}`)).json.entries[0];
    expect(entry).toMatchObject({ label: 'Soy Sauce Chicken', recipeId: null, eatingOut: false });

    expect((await member.put(`/api/plan/entries/${entry.id}/eating-out`, { eatingOut: true })).status).toBe(200);
    expect((await member.get(`/api/plan?${WEEK}`)).json.entries[0]).toMatchObject({ label: 'Soy Sauce Chicken', recipeId: null, eatingOut: true });
    // It is a restaurant now: bringing the recipe back does not turn it into home cooking again.
    await member.post(`/api/trash/${recipe}/restore`);
    expect((await member.get(`/api/plan?${WEEK}`)).json.entries[0]).toMatchObject({ recipeId: null, eatingOut: true });
  });

  it('says which way round a date range should be', async () => {
    const { member } = await planSetup();
    expect((await member.get('/api/plan?from=2026-11-22&to=2026-11-16')).json.error).toBe('from must be on or before to');
    expect((await member.get('/api/settings/holidays?from=2026-11-22&to=2026-11-16')).json.error).toBe('from must be on or before to');
  });
});

describe('holidays', () => {
  it('refuses dates that do not exist', async () => {
    const { member } = await planSetup();
    expect((await member.get('/api/settings/holidays?from=2026-99-99&to=2026-12-31')).status).toBe(400);
    expect((await member.get('/api/settings/holidays?from=2026-01-01&to=2026-02-30')).status).toBe(400);
  });

  it('includes the years in the middle of a long range, and refuses very long ones', async () => {
    const { member } = await planSetup();
    await member.patch('/api/settings', { holidayCalendars: ['HK'] });
    const dates = (await member.get('/api/settings/holidays?from=2024-12-01&to=2026-01-31')).json.map((h: any) => h.date);
    expect(dates).toContain('2025-01-01');
    expect(dates).toContain('2025-12-25');
    expect((await member.get('/api/settings/holidays?from=2000-01-01&to=2099-12-31')).status).toBe(400);
  });
});

describe('household settings', () => {
  it('keeps the other settings when one stored setting is no longer valid', async () => {
    const { db, member } = await planSetup();
    await member.patch('/api/settings', { staples: ['生抽', '鹽'], aiRules: 'Use metric units.' });
    // e.g. a value an older or newer version wrote
    const row = db.$client.prepare("select value from settings where key = 'household'").get() as { value: string };
    db.$client.prepare("update settings set value = ? where key = 'household'").run(JSON.stringify({ ...JSON.parse(row.value), weekStart: 'friday' }));

    const s = (await member.get('/api/settings')).json;
    expect(s.weekStart).toBe('monday');
    expect(s.staples).toEqual(['生抽', '鹽']);
    expect(s.aiRules).toBe('Use metric units.');
  });
});

describe('ingredient amounts', () => {
  it('does not read "1 1/0" as infinity', () => {
    expect(parseQuantity('1 1/0')).toBeNull();
    expect(parseQuantity('1 1/2')).toBe(1.5);
  });

  it('does not read a number too long to hold as infinity', () => {
    const huge = '9'.repeat(400);
    for (const s of [huge, `${huge}/1`, `${huge} 1/2`, `1 ${huge}/1`]) expect(parseQuantity(s)).toBeNull();
  });
});

describe('page addresses', () => {
  it('says "not found" for ids that are not numbers', async () => {
    const { member, admin } = await planSetup();
    expect((await member.patch('/api/tags/abc', { name: 'x' })).status).toBe(404);
    expect((await member.del('/api/tags/abc')).status).toBe(404);
    expect((await member.patch('/api/tags/groups/abc', { name: 'x' })).status).toBe(404);
    expect((await member.del('/api/tags/groups/abc')).status).toBe(404);
    expect((await admin.post('/api/admin/members/abc/reset-link')).status).toBe(404);
    expect((await admin.post('/api/admin/members/abc/sign-out')).status).toBe(404);
    expect((await admin.del('/api/admin/members/abc')).status).toBe(404);
    expect((await admin.del('/api/admin/invites/abc')).status).toBe(404);
  });

  it('says "not found" when removing a place that does not exist', async () => {
    const { member } = await planSetup();
    expect((await member.del('/api/places/999')).status).toBe(404);
  });

  it('refuses a collection filter that is not a number', async () => {
    const { member } = await planSetup();
    expect((await member.get('/api/recipes?collection=abc')).status).toBe(400);
    expect((await member.get('/api/recipes?collection=')).status).toBe(200);
    for (const bad of ['0', '000', '-1', '1.5', '99999999999999999999']) {
      expect((await member.get(`/api/recipes?collection=${bad}`)).status).toBe(400);
    }
  });
});

describe('ratings', () => {
  it('still counts the hearts of a member whose account was removed', async () => {
    const { app } = makeTestApp();
    const { member: issac, admin } = await createMember(app, 'Issac');
    const { member: beth, id: bethId } = await createMember(app, 'Beth');
    const recipe = (await issac.post('/api/recipes', recipeBody())).json.id;
    await issac.post(`/api/recipes/${recipe}/comments`, { body: 'Great', rating: 4 });
    await beth.post(`/api/recipes/${recipe}/comments`, { body: 'Too salty', rating: 2 });
    expect((await admin.del(`/api/admin/members/${bethId}`)).status).toBe(200);

    const { rating } = (await issac.get(`/api/recipes/${recipe}`)).json;
    expect(rating).toMatchObject({ average: 3, count: 2 });
    expect(rating.people).toEqual([
      { name: 'A former member', rating: 2 },
      { name: 'Issac', rating: 4 },
    ]);
    const list = (await issac.get('/api/recipes')).json;
    expect(list.recipes.find((r: any) => r.id === recipe).rating).toMatchObject({ average: 3, count: 2 });
  });
});

describe('Authorization headers that are not ours', () => {
  it('are ignored, so a proxy that adds one does not break the app', async () => {
    const { app } = makeTestApp();
    const { member } = await createMember(app, 'Issac');
    const guest = new Client(app);
    expect((await guest.request('GET', '/api/recipes', undefined, { authorization: 'Basic dXNlcjpwYXNz' })).status).toBe(200);
    expect((await member.request('GET', '/api/me/sessions', undefined, { authorization: 'Bearer some-other-token' })).status).toBe(200);
    expect((await guest.request('GET', '/api/recipes', undefined, { authorization: 'Bearer wc_notARealKey' })).status).toBe(401);
    // Another service's token that merely starts with WC_ is not ours either.
    expect((await guest.request('GET', '/api/recipes', undefined, { authorization: 'Bearer WC_other_service_token' })).status).toBe(200);
  });

  it('accept the word Bearer in any case, as the standard allows', async () => {
    const { app } = makeTestApp();
    const { member } = await createMember(app, 'Issac');
    const key = (await member.post('/api/me/keys', { name: 'Claude', scope: 'write' })).json.key as string;
    const guest = new Client(app);
    for (const scheme of ['Bearer', 'bearer', 'BEARER']) {
      const res = await guest.request('POST', '/api/recipes', recipeBody(), { authorization: `${scheme} ${key}` });
      expect(res.status).toBe(201);
    }
    // The key itself is exact.
    expect((await guest.request('POST', '/api/recipes', recipeBody(), { authorization: `Bearer ${key.toUpperCase()}` })).status).not.toBe(201);
  });
});
