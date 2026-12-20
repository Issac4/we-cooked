import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { formatTimerInput, parseTimer, timerLabel } from '@wecooked/shared';
import { cleanOrphanUploads } from '../uploads/service.js';
import { purgeTrash } from '../recipes/service.js';
import { Client, createMember, makeTestApp, recipeBody } from '../test/helpers.js';

async function tagId(client: Client, name: string): Promise<number> {
  const groups = (await client.get('/api/tags')).json as Array<{ tags: Array<{ id: number; name: string }> }>;
  const tag = groups.flatMap((g) => g.tags).find((t) => t.name === name);
  if (!tag) throw new Error(`no tag ${name}`);
  return tag.id;
}

describe('browsing', () => {
  it('starts with the default filter groups and no recipes', async () => {
    const { app } = makeTestApp();
    const guest = new Client(app);
    const groups = (await guest.get('/api/tags')).json;
    expect(groups.map((g: any) => g.name)).toEqual(['Protein', 'Meal', 'Cuisine']);
    expect((await guest.get('/api/recipes')).json).toEqual({ recipes: [], total: 0 });
  });

  it('lets guests read recipes but not write', async () => {
    const { app } = makeTestApp();
    const { member } = await createMember(app, 'Issac');
    const created = (await member.post('/api/recipes', recipeBody())).json;
    const guest = new Client(app);
    expect((await guest.get(`/api/recipes/${created.id}`)).json.title).toBe('Soy Sauce Chicken');
    expect((await guest.post('/api/recipes', recipeBody())).status).toBe(401);
    expect((await guest.put(`/api/recipes/${created.id}`, { ...recipeBody(), baseUpdatedAt: created.updatedAt })).status).toBe(401);
    expect((await guest.del(`/api/recipes/${created.id}`)).status).toBe(401);
    expect((await guest.get('/api/trash')).status).toBe(401);
    expect((await guest.post('/api/tags/groups', { name: 'X' })).status).toBe(401);
  });

  it('filters by tags, searches names and ingredients, and sorts', async () => {
    const { app } = makeTestApp();
    const { member } = await createMember(app, 'Issac');
    const chicken = await tagId(member, 'Chicken');
    const dinner = await tagId(member, 'Dinner');
    const breakfast = await tagId(member, 'Breakfast');
    await member.post('/api/recipes', recipeBody({ title: 'Soy Sauce Chicken', otherName: '豉油雞', tagIds: [chicken, dinner], prepMins: 10, cookMins: 35 }));
    await member.post('/api/recipes', recipeBody({ title: 'Chicken Congee', otherName: '雞粥', tagIds: [chicken, breakfast], prepMins: 5, cookMins: 55 }));
    await member.post(
      '/api/recipes',
      recipeBody({
        title: 'Apple Tart',
        otherName: '',
        tagIds: [],
        prepMins: 5,
        cookMins: 10,
        ingredients: [{ name: '', items: [{ quantity: 3, unit: '', name: 'Fuji apples', note: '' }] }],
      }),
    );

    const titles = async (qs: string) => ((await member.get(`/api/recipes?${qs}`)).json.recipes as any[]).map((r) => r.title);
    expect(await titles(`tags=${chicken}`)).toHaveLength(2);
    expect(await titles(`tags=${chicken},${dinner}`)).toEqual(['Soy Sauce Chicken']);
    expect(await titles(`tags=${chicken},999999`)).toEqual([]);
    expect(await titles('q=congee')).toEqual(['Chicken Congee']);
    expect(await titles('q=雞')).toHaveLength(2);
    expect(await titles('q=fuji')).toEqual(['Apple Tart']);
    expect(await titles('q=100%')).toEqual([]);
    expect(await titles('sort=title')).toEqual(['Apple Tart', 'Chicken Congee', 'Soy Sauce Chicken']);
    expect(await titles('sort=time')).toEqual(['Apple Tart', 'Soy Sauce Chicken', 'Chicken Congee']);
    expect(await titles('sort=new')).toEqual(['Apple Tart', 'Chicken Congee', 'Soy Sauce Chicken']);

    const card = (await member.get(`/api/recipes?tags=${dinner}`)).json.recipes[0];
    expect(card.tags.map((t: any) => t.name)).toEqual(['Chicken', 'Dinner']);
  });

  it('searches the words of ingredients, not the way they are stored', async () => {
    const { app } = makeTestApp();
    const { member } = await createMember(app, 'Issac');
    const body = (title: string, ingredients: unknown) => recipeBody({ title, otherName: '', tagIds: [], ingredients });
    const tart = (await member.post('/api/recipes', body('Apple Tart', [{ name: 'Pastry', items: [{ quantity: 3, unit: 'pcs', name: 'Fuji apples', note: 'peeled' }] }]))).json;
    await member.post('/api/recipes', body('白切雞', [{ name: '', items: [{ quantity: 1, unit: '隻', name: '光雞', note: '約1.4公斤' }] }]));
    const titles = async (q: string) => ((await member.get(`/api/recipes?q=${encodeURIComponent(q)}`)).json.recipes as any[]).map((r) => r.title);

    // Field names of the stored ingredients are not words in any recipe.
    for (const q of ['quantity', 'unit', 'name', 'note', 'items']) expect(await titles(q)).toEqual([]);
    // Names, notes and section names are; so is a single Chinese character.
    expect(await titles('fuji')).toEqual(['Apple Tart']);
    expect(await titles('peeled')).toEqual(['Apple Tart']);
    expect(await titles('pastry')).toEqual(['Apple Tart']);
    expect(await titles('雞')).toEqual(['白切雞']);
    expect(await titles('光')).toEqual(['白切雞']);
    expect(await titles('公斤')).toEqual(['白切雞']);

    // Editing the ingredients updates what is found.
    await member.put(`/api/recipes/${tart.id}`, { ...body('Apple Tart', [{ name: '', items: [{ quantity: 2, unit: '', name: 'Pears', note: '' }] }]), baseUpdatedAt: tart.updatedAt });
    expect(await titles('fuji')).toEqual([]);
    expect(await titles('pears')).toEqual(['Apple Tart']);
  });

  it('matches any tag within a group and every group that has a selection', async () => {
    const { app } = makeTestApp();
    const { member } = await createMember(app, 'Issac');
    const beef = await tagId(member, 'Beef');
    const chicken = await tagId(member, 'Chicken');
    const pork = await tagId(member, 'Pork');
    const lunch = await tagId(member, 'Lunch');
    const dinner = await tagId(member, 'Dinner');
    const cantonese = await tagId(member, 'Cantonese');
    await member.post('/api/recipes', recipeBody({ title: 'Beef Chow Fun', tagIds: [beef, dinner, cantonese] }));
    await member.post('/api/recipes', recipeBody({ title: 'Chicken Sandwich', tagIds: [chicken, lunch] }));
    await member.post('/api/recipes', recipeBody({ title: 'Char Siu', tagIds: [pork, dinner, cantonese] }));
    await member.post('/api/recipes', recipeBody({ title: 'Beef Stew', tagIds: [beef] }));

    const titles = async (ids: number[]) => ((await member.get(`/api/recipes?sort=title&tags=${ids.join(',')}`)).json.recipes as any[]).map((r) => r.title);
    // Beef or Chicken
    expect(await titles([beef, chicken])).toEqual(['Beef Chow Fun', 'Beef Stew', 'Chicken Sandwich']);
    // (Beef or Chicken) and Dinner
    expect(await titles([beef, chicken, dinner])).toEqual(['Beef Chow Fun']);
    // (Beef or Chicken) and (Lunch or Dinner)
    expect(await titles([beef, chicken, lunch, dinner])).toEqual(['Beef Chow Fun', 'Chicken Sandwich']);
    // (Beef or Chicken) and (Lunch or Dinner) and Cantonese
    expect(await titles([beef, chicken, lunch, dinner, cantonese])).toEqual(['Beef Chow Fun']);
  });
});

describe('creating and editing', () => {
  it('stores the full recipe with author names', async () => {
    const { app } = makeTestApp();
    const { member } = await createMember(app, 'Issac');
    const res = await member.post('/api/recipes', recipeBody());
    expect(res.status).toBe(201);
    const r = (await new Client(app).get(`/api/recipes/${res.json.id}`)).json;
    expect(r.otherName).toBe('豉油雞');
    expect(r.ingredients[0].items[1]).toEqual({ quantity: 250, unit: 'ml', name: 'light soy sauce', note: '' });
    expect(r.steps.map((s: any) => s.section)).toEqual(['preparation', 'cooking']);
    expect(r.createdBy).toBe('Issac');
    expect(r.updatedBy).toBe('Issac');
    expect(r.needsReview).toBe(false);
  });

  it('explains what is wrong with a bad recipe', async () => {
    const { app } = makeTestApp();
    const { member } = await createMember(app, 'Issac');
    const res = await member.post(
      '/api/recipes',
      recipeBody({
        title: '  ',
        steps: [{ section: 'frying', text: 'x' }],
      }),
    );
    expect(res.status).toBe(400);
    expect(res.json.fields.title).toBeTruthy();
    expect(res.json.fields['steps.0.section']).toBeTruthy();
  });

  it('rejects unknown tags and lists how to find the right ones', async () => {
    const { app } = makeTestApp();
    const { member } = await createMember(app, 'Issac');
    const res = await member.post('/api/recipes', recipeBody({ tagIds: [9999] }));
    expect(res.status).toBe(400);
    expect(res.json.error).toMatch(/9999.*GET \/api\/tags/);
  });

  it('lets any member edit anyone’s recipe, and refuses a stale save', async () => {
    const { app } = makeTestApp();
    const { member: issac } = await createMember(app, 'Issac');
    const { member: sam } = await createMember(app, 'Sam');
    const created = (await issac.post('/api/recipes', recipeBody())).json;

    const samSave = await sam.put(`/api/recipes/${created.id}`, { ...recipeBody({ title: 'Better Soy Chicken' }), baseUpdatedAt: created.updatedAt });
    expect(samSave.status).toBe(200);
    expect(samSave.json.updatedBy).toBe('Sam');
    expect(samSave.json.createdBy).toBe('Issac');

    // Issac still has the old version open.
    const stale = await issac.put(`/api/recipes/${created.id}`, { ...recipeBody({ title: 'Mine' }), baseUpdatedAt: created.updatedAt });
    expect(stale.status).toBe(409);
    expect((await issac.get(`/api/recipes/${created.id}`)).json.title).toBe('Better Soy Chicken');
  });

  it('drops empty ingredient sections', async () => {
    const { app } = makeTestApp();
    const { member } = await createMember(app, 'Issac');
    const res = await member.post(
      '/api/recipes',
      recipeBody({
        ingredients: [
          { name: 'Sauce', items: [] },
          { name: '', items: [{ quantity: null, unit: 'a pinch', name: 'salt', note: '' }] },
        ],
      }),
    );
    expect(res.json.ingredients).toEqual([{ name: '', items: [{ quantity: null, unit: 'a pinch', name: 'salt', note: '' }] }]);
  });
});

describe('Trash', () => {
  it('hides deleted recipes, restores them, and purges after 30 days', async () => {
    const { app, db } = makeTestApp();
    const { member: issac } = await createMember(app, 'Issac');
    const { member: sam } = await createMember(app, 'Sam');
    const { id } = (await issac.post('/api/recipes', recipeBody())).json;

    expect((await sam.del(`/api/recipes/${id}`)).status).toBe(200);
    expect((await new Client(app).get(`/api/recipes/${id}`)).status).toBe(404);
    expect((await issac.get('/api/recipes')).json.total).toBe(0);
    const trash = (await issac.get('/api/trash')).json;
    expect(trash[0]).toMatchObject({ id, title: 'Soy Sauce Chicken', deletedBy: 'Sam' });

    expect((await issac.post(`/api/trash/${id}/restore`)).status).toBe(200);
    expect((await issac.get('/api/recipes')).json.total).toBe(1);

    await issac.del(`/api/recipes/${id}`);
    db.$client.prepare('update recipes set deleted_at = ? where id = ?').run(Date.now() - 31 * 86_400_000, id);
    expect(purgeTrash(db)).toBe(1);
    expect((await issac.get('/api/trash')).json).toEqual([]);
  });
});

describe('photos', () => {
  async function bigPhoto() {
    return sharp({ create: { width: 3000, height: 2000, channels: 3, background: '#c86' } })
      .jpeg()
      .toBuffer();
  }

  it('resizes to WebP with a thumbnail and serves both', async () => {
    const { app } = makeTestApp();
    const { member } = await createMember(app, 'Issac');
    const res = await member.upload('/api/uploads', await bigPhoto());
    expect(res.status).toBe(201);
    expect(res.json).toMatchObject({ width: 1600, height: 1067 });

    const full = await app.request(`/uploads/${res.json.id}.webp`);
    expect(full.status).toBe(200);
    expect(full.headers.get('content-type')).toBe('image/webp');
    expect(full.headers.get('cache-control')).toMatch(/immutable/);
    const thumb = Buffer.from(await (await app.request(`/uploads/${res.json.id}-thumb.webp`)).arrayBuffer());
    expect((await sharp(thumb).metadata()).width).toBe(640);
    expect((await app.request('/uploads/../wecooked.db')).status).toBe(404);
  });

  it('refuses non-images and guests', async () => {
    const { app } = makeTestApp();
    const { member } = await createMember(app, 'Issac');
    const bad = await member.upload('/api/uploads', new TextEncoder().encode('not an image'), 'notes.txt', 'text/plain');
    expect(bad.status).toBe(400);
    expect((await new Client(app).upload('/api/uploads', await bigPhoto())).status).toBe(401);
  });

  it('cleans up photos no recipe uses, after a day', async () => {
    const { app, db, config } = makeTestApp();
    const { member } = await createMember(app, 'Issac');
    const used = (await member.upload('/api/uploads', await bigPhoto())).json.id;
    const unused = (await member.upload('/api/uploads', await bigPhoto())).json.id;
    await member.post('/api/recipes', recipeBody({ coverPhoto: used }));

    expect(await cleanOrphanUploads(db, config.dataDir)).toBe(0); // too new
    db.$client.prepare('update uploads set created_at = ?').run(Date.now() - 2 * 86_400_000);
    expect(await cleanOrphanUploads(db, config.dataDir)).toBe(1);
    expect(fs.existsSync(path.join(config.dataDir, 'uploads', `${unused}.webp`))).toBe(false);
    expect(fs.existsSync(path.join(config.dataDir, 'uploads', `${used}.webp`))).toBe(true);
  });

  it('refuses a cover photo id that was never uploaded', async () => {
    const { app } = makeTestApp();
    const { member } = await createMember(app, 'Issac');
    expect((await member.post('/api/recipes', recipeBody({ coverPhoto: 'doesNotExist123' }))).status).toBe(400);
  });
});

describe('filter groups and tags', () => {
  it('can be added, renamed and removed by members; removing a tag untags recipes', async () => {
    const { app } = makeTestApp();
    const { member } = await createMember(app, 'Issac');
    const group = (await member.post('/api/tags/groups', { name: 'Method' })).json;
    expect((await member.post('/api/tags/groups', { name: 'method' })).status).toBe(409);
    const steamed = (await member.post('/api/tags', { groupId: group.id, name: 'Steamed' })).json;
    expect((await member.post('/api/tags', { groupId: group.id, name: 'STEAMED' })).status).toBe(409);
    expect((await member.patch(`/api/tags/${steamed.id}`, { name: 'Steaming' })).status).toBe(200);

    const { id } = (await member.post('/api/recipes', recipeBody({ tagIds: [steamed.id] }))).json;
    expect((await member.get(`/api/recipes/${id}`)).json.tags[0].name).toBe('Steaming');
    expect((await member.del(`/api/tags/groups/${group.id}`)).status).toBe(200);
    expect((await member.get(`/api/recipes/${id}`)).json.tags).toEqual([]);
  });
});

describe('tag order', () => {
  it('is always A to Z, wherever a tag was added', async () => {
    const { app } = makeTestApp();
    const { member } = await createMember(app, 'Issac');
    const groups = (await member.get('/api/tags')).json;
    const cuisine = groups.find((g: any) => g.name === 'Cuisine');
    await member.post('/api/tags', { groupId: cuisine.id, name: 'Hakka' });
    await member.post('/api/tags', { groupId: cuisine.id, name: 'african' });
    const names = (await member.get('/api/tags')).json.find((g: any) => g.name === 'Cuisine').tags.map((t: any) => t.name);
    expect(names).toEqual(['african', 'Cantonese', 'Chinese', 'Hakka', 'Japanese', 'Korean', 'Southeast Asian', 'Western']);
    const protein = groups.find((g: any) => g.name === 'Protein').tags.map((t: any) => t.name);
    expect(protein).toEqual([...protein].sort((a: string, b: string) => a.localeCompare(b)));

    // Tags on a recipe follow the same order within each group.
    const ids = (await member.get('/api/tags')).json
      .flatMap((g: any) => g.tags)
      .filter((t: any) => ['Pork', 'Beef', 'Hakka'].includes(t.name))
      .map((t: any) => t.id);
    const { id } = (await member.post('/api/recipes', recipeBody({ tagIds: ids }))).json;
    expect((await member.get(`/api/recipes/${id}`)).json.tags.map((t: any) => t.name)).toEqual(['Beef', 'Pork', 'Hakka']);
  });
});

describe('step timers', () => {
  it('reads what people type', () => {
    expect(parseTimer('15')).toBe(15);
    expect(parseTimer('1.5')).toBe(1.5);
    expect(parseTimer('1:30')).toBe(1.5);
    expect(parseTimer('0:30')).toBe(0.5);
    expect(parseTimer('45s')).toBe(0.75);
    expect(parseTimer('90 sec')).toBe(1.5);
    expect(parseTimer('2 min')).toBe(2);
    expect(parseTimer('')).toBeNull();
    expect(parseTimer('0')).toBe('bad');
    expect(parseTimer('1:75')).toBe('bad');
    expect(parseTimer('soon')).toBe('bad');
    expect(formatTimerInput(0.5)).toBe('0:30');
    expect(formatTimerInput(15)).toBe('15');
    expect(timerLabel(0.5)).toBe('30 s');
    expect(timerLabel(1.5)).toBe('1:30');
    expect(timerLabel(20)).toBe('20 min');
  });

  it('accepts timers in whole seconds and keeps whole minutes as before', async () => {
    const { app } = makeTestApp();
    const { member } = await createMember(app, 'Issac');
    const steps = (timerMins: number | null) => [{ section: 'cooking', title: '', text: 'Rest.', timerMins }];
    const half = await member.post('/api/recipes', recipeBody({ steps: steps(0.5) }));
    expect(half.status).toBe(201);
    expect(half.json.steps[0].timerMins).toBe(0.5);
    expect((await member.post('/api/recipes', recipeBody({ steps: steps(15) }))).json.steps[0].timerMins).toBe(15);
    const odd = await member.post('/api/recipes', recipeBody({ steps: steps(0.51) }));
    expect(odd.status).toBe(400);
    expect(odd.json.fields['steps.0.timerMins']).toMatch(/whole seconds/);
  });
});

describe('link titles', () => {
  it('only looks up YouTube links', async () => {
    const { app } = makeTestApp();
    const { member } = await createMember(app, 'Issac');
    expect((await member.get('/api/link-preview?url=http://169.254.169.254/latest')).status).toBe(404);
    expect((await member.get('/api/link-preview?url=nonsense')).status).toBe(400);
  });
});
