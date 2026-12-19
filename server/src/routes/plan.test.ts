import { describe, expect, it } from 'vitest';
import { eventTimeLabel, formatDuration } from '@wecooked/shared';
import { purgeTrash } from '../recipes/service.js';
import { Client, createMember, makeTestApp, recipeBody } from '../test/helpers.js';

const WEEK = 'from=2026-11-16&to=2026-11-22';

async function setup() {
  const t = makeTestApp();
  const { member } = await createMember(t.app, 'Issac');
  const view = (await member.get(`/api/plan?${WEEK}`)).json;
  const rowId = (name: string) => view.rows.find((r: any) => r.name === name).id as number;
  return { ...t, member, view, dinner: rowId('Dinner'), lunch: rowId('Lunch'), breakfast: rowId('Breakfast') };
}

describe('meal plan', () => {
  it('is for members only', async () => {
    const { app } = makeTestApp();
    const guest = new Client(app);
    expect((await guest.get(`/api/plan?${WEEK}`)).status).toBe(401);
    expect((await guest.post('/api/plan/entries', { dates: ['2026-11-16'], rowId: 1, text: 'x' })).status).toBe(401);
    expect((await guest.get('/api/settings')).status).toBe(401);
    expect((await guest.get('/api/places')).status).toBe(401);
  });

  it('starts with Breakfast, Lunch and Dinner and a Monday week', async () => {
    const { view } = await setup();
    expect(view.rows.map((r: any) => r.name)).toEqual(['Breakfast', 'Lunch', 'Dinner']);
    expect(view.weekStart).toBe('monday');
    expect(view.entries).toEqual([]);
  });

  it('adds a recipe to several days at once, and plain text', async () => {
    const { member, dinner, lunch } = await setup();
    const { id } = (await member.post('/api/recipes', recipeBody({ title: 'Soy Sauce Chicken' }))).json;
    const added = await member.post('/api/plan/entries', { dates: ['2026-11-16', '2026-11-18', '2026-11-20'], rowId: dinner, recipeId: id });
    expect(added.status).toBe(201);
    expect(added.json).toHaveLength(3);
    await member.post('/api/plan/entries', { dates: ['2026-11-16'], rowId: dinner, text: 'Stir-fried choy sum' });
    await member.post('/api/plan/entries', { dates: ['2026-11-16'], rowId: lunch, text: 'Leftovers' });

    const entries = (await member.get(`/api/plan?${WEEK}`)).json.entries;
    const monDinner = entries.filter((e: any) => e.date === '2026-11-16' && e.rowId === dinner);
    expect(monDinner.map((e: any) => [e.label, e.recipeId !== null, e.position])).toEqual([
      ['Soy Sauce Chicken', true, 0],
      ['Stir-fried choy sum', false, 1],
    ]);
    expect((await member.post('/api/plan/entries', { dates: ['2026-11-16'], rowId: dinner })).status).toBe(400);
    expect((await member.post('/api/plan/entries', { dates: ['2026-02-30'], rowId: dinner, text: 'x' })).status).toBe(400);
  });

  it('follows recipe renames, and keeps the name if the recipe is deleted', async () => {
    const { member, db, dinner } = await setup();
    const r = (await member.post('/api/recipes', recipeBody({ title: 'Congee' }))).json;
    await member.post('/api/plan/entries', { dates: ['2026-11-17'], rowId: dinner, recipeId: r.id });
    await member.put(`/api/recipes/${r.id}`, { ...recipeBody({ title: 'Chicken Congee' }), baseUpdatedAt: r.updatedAt });
    expect((await member.get(`/api/plan?${WEEK}`)).json.entries[0].label).toBe('Chicken Congee');

    await member.del(`/api/recipes/${r.id}`);
    const trashed = (await member.get(`/api/plan?${WEEK}`)).json.entries[0];
    expect(trashed).toMatchObject({ recipeId: null });
    db.$client.prepare('update recipes set deleted_at = ?').run(Date.now() - 40 * 86_400_000);
    purgeTrash(db);
    expect((await member.get(`/api/plan?${WEEK}`)).json.entries[0]).toMatchObject({ recipeId: null, label: 'Congee' });
  });

  it('moves and copies entries between cells', async () => {
    const { member, dinner, lunch } = await setup();
    const [e] = (await member.post('/api/plan/entries', { dates: ['2026-11-16'], rowId: dinner, text: 'Hotpot' })).json;
    await member.patch(`/api/plan/entries/${e.id}`, { date: '2026-11-21', rowId: lunch });
    await member.patch(`/api/plan/entries/${e.id}`, { date: '2026-11-22', rowId: lunch, copy: true });
    const entries = (await member.get(`/api/plan?${WEEK}`)).json.entries;
    expect(entries.map((x: any) => [x.date, x.rowId, x.label])).toEqual([
      ['2026-11-21', lunch, 'Hotpot'],
      ['2026-11-22', lunch, 'Hotpot'],
    ]);
    expect((await member.del(`/api/plan/entries/${e.id}`)).status).toBe(200);
    expect((await member.del(`/api/plan/entries/${e.id}`)).status).toBe(200);
  });

  it('edits what a meal is, keeping its cell', async () => {
    const { member, dinner } = await setup();
    const { id } = (await member.post('/api/recipes', recipeBody({ title: 'Mapo Tofu' }))).json;
    const [a, b] = (await member.post('/api/plan/entries', { dates: ['2026-11-16'], rowId: dinner, text: 'Leftover' })).json.concat(
      (await member.post('/api/plan/entries', { dates: ['2026-11-16'], rowId: dinner, text: 'Rice' })).json,
    );
    // Fix a typo, then link a recipe, then make it eating out, then back to text.
    expect((await member.request('PUT', `/api/plan/entries/${a.id}`, { text: 'Leftovers' })).json).toMatchObject({ id: a.id, label: 'Leftovers', recipeId: null, eatingOut: false });
    expect((await member.request('PUT', `/api/plan/entries/${a.id}`, { recipeId: id })).json).toMatchObject({ label: 'Mapo Tofu', recipeId: id });
    const out = (await member.request('PUT', `/api/plan/entries/${a.id}`, { text: 'PizzaHut', eatingOut: true })).json;
    expect(out).toMatchObject({ label: 'PizzaHut', recipeId: null, eatingOut: true, placeId: expect.any(Number) });
    expect((await member.request('PUT', `/api/plan/entries/${a.id}`, { text: 'Leftovers' })).json).toMatchObject({ label: 'Leftovers', placeId: null, eatingOut: false });
    const entries = (await member.get(`/api/plan?${WEEK}`)).json.entries;
    // Still first in the cell, same day and row.
    expect(entries.map((e: any) => [e.id, e.date, e.rowId])).toEqual([
      [a.id, '2026-11-16', dinner],
      [b.id, '2026-11-16', dinner],
    ]);
    expect((await member.request('PUT', `/api/plan/entries/${a.id}`, { text: '' })).status).toBe(400);
    expect((await member.request('PUT', `/api/plan/entries/${a.id}`, { recipeId: id, eatingOut: true })).status).toBe(400);
    expect((await member.request('PUT', '/api/plan/entries/99999', { text: 'x' })).status).toBe(404);
  });

  it('undo: a removed meal comes back in its place; a move goes back exactly; a copy can be removed', async () => {
    const { member, dinner, lunch } = await setup();
    const { id: recipeId } = (await member.post('/api/recipes', recipeBody({ title: 'Mapo Tofu' }))).json;
    const [first] = (await member.post('/api/plan/entries', { dates: ['2026-11-16'], rowId: dinner, recipeId })).json;
    const [second] = (await member.post('/api/plan/entries', { dates: ['2026-11-16'], rowId: dinner, text: 'Rice' })).json;
    const order = async () => (await member.get(`/api/plan?${WEEK}`)).json.entries.map((e: any) => [e.label, e.date, e.rowId]);

    // Remove, then restore at its old position: first again, recipe link kept.
    await member.del(`/api/plan/entries/${first.id}`);
    const back = await member.post('/api/plan/entries/restore', {
      date: first.date,
      rowId: first.rowId,
      position: first.position,
      recipeId: first.recipeId,
      placeId: first.placeId,
      label: first.label,
    });
    expect(back.status).toBe(201);
    expect(back.json).toMatchObject({ label: 'Mapo Tofu', recipeId });
    expect(await order()).toEqual([
      ['Mapo Tofu', '2026-11-16', dinner],
      ['Rice', '2026-11-16', dinner],
    ]);

    // Move away and back with its old position: first again.
    await member.patch(`/api/plan/entries/${back.json.id}`, { date: '2026-11-18', rowId: lunch });
    await member.patch(`/api/plan/entries/${back.json.id}`, { date: '2026-11-16', rowId: dinner, position: first.position });
    expect(await order()).toEqual([
      ['Mapo Tofu', '2026-11-16', dinner],
      ['Rice', '2026-11-16', dinner],
    ]);

    // A copy says which entry it made, so it can be taken away.
    const copy = (await member.patch(`/api/plan/entries/${second.id}`, { date: '2026-11-17', rowId: dinner, copy: true })).json;
    expect(copy.id).not.toBe(second.id);
    await member.del(`/api/plan/entries/${copy.id}`);
    expect(await order()).toHaveLength(2);

    // A recipe trashed since then comes back as text.
    await member.del(`/api/plan/entries/${back.json.id}`);
    await member.del(`/api/recipes/${recipeId}`);
    const asText = await member.post('/api/plan/entries/restore', { date: '2026-11-16', rowId: dinner, position: 0, recipeId, placeId: null, label: 'Mapo Tofu' });
    expect(asText.json).toMatchObject({ label: 'Mapo Tofu', recipeId: null });
    expect((await member.post('/api/plan/entries/restore', { date: '2026-11-16', rowId: 99999, position: 0, recipeId: null, placeId: null, label: 'x' })).status).toBe(404);
  });

  it('copies last week into an empty week only', async () => {
    const { member, dinner } = await setup();
    await member.post('/api/plan/entries', { dates: ['2026-11-09', '2026-11-13'], rowId: dinner, text: 'Fish' });
    const res = await member.post('/api/plan/copy-week', { from: '2026-11-09', to: '2026-11-16' });
    expect(res.json.copied).toBe(2);
    expect((await member.get(`/api/plan?${WEEK}`)).json.entries.map((e: any) => e.date)).toEqual(['2026-11-16', '2026-11-20']);
    expect((await member.post('/api/plan/copy-week', { from: '2026-11-09', to: '2026-11-16' })).status).toBe(409);
  });

  it('adds, renames, reorders and removes rows', async () => {
    const { member, dinner, breakfast, lunch } = await setup();
    const snack = (await member.post('/api/plan/rows', { name: 'Kids’ snack' })).json;
    await member.request('PUT', '/api/plan/rows/order', { ids: [breakfast, lunch, snack.id, dinner] });
    await member.patch(`/api/plan/rows/${snack.id}`, { name: 'Snack' });
    expect((await member.get(`/api/plan?${WEEK}`)).json.rows.map((r: any) => r.name)).toEqual(['Breakfast', 'Lunch', 'Snack', 'Dinner']);
    expect((await member.request('PUT', '/api/plan/rows/order', { ids: [breakfast, lunch] })).status).toBe(409);

    await member.post('/api/plan/entries', { dates: ['2026-11-16'], rowId: snack.id, text: 'Apple' });
    await member.del(`/api/plan/rows/${snack.id}`);
    const view = (await member.get(`/api/plan?${WEEK}`)).json;
    expect(view.rows).toHaveLength(3);
    expect(view.entries).toEqual([]);
  });

  it('shows events that overlap the week', async () => {
    const { member } = await setup();
    await member.post('/api/plan/events', { name: 'Weekend trip', from: '2026-11-21', to: '2026-11-23', away: true });
    await member.post('/api/plan/events', { name: 'Last month', from: '2026-10-01', to: '2026-10-03', away: true });
    expect((await member.post('/api/plan/events', { name: 'Backwards', from: '2026-11-20', to: '2026-11-19' })).status).toBe(400);
    const events = (await member.get(`/api/plan?${WEEK}`)).json.events;
    expect(events).toEqual([
      { id: expect.any(Number), name: 'Weekend trip', from: '2026-11-21', to: '2026-11-23', away: true, kind: 'days', afterRowId: null, time: null, durationMin: null, color: 'lavender' },
    ]);
  });

  it('places one-day events between meal rows, moves them, and keeps them when rows change', async () => {
    const { member, breakfast, lunch, dinner } = await setup();
    // Between meals: one day, never away, even if asked; time is just a label.
    const res = await member.post('/api/plan/events', {
      name: 'Massage - Beth',
      from: '2026-11-18',
      to: '2026-11-20',
      away: true,
      kind: 'between',
      afterRowId: lunch,
      time: '14:15',
      durationMin: 60,
      color: 'pink',
    });
    expect(res.status).toBe(201);
    expect(res.json).toMatchObject({ from: '2026-11-18', to: '2026-11-18', away: false, kind: 'between', afterRowId: lunch, time: '14:15', durationMin: 60, color: 'pink' });
    expect((await member.post('/api/plan/events', { name: 'x', from: '2026-11-18', to: '2026-11-18', kind: 'between', durationMin: 0 })).status).toBe(400);
    const id = res.json.id;
    expect((await member.post('/api/plan/events', { name: 'x', from: '2026-11-18', to: '2026-11-18', kind: 'between', time: '25:00' })).status).toBe(400);
    expect((await member.post('/api/plan/events', { name: 'x', from: '2026-11-18', to: '2026-11-18', color: 'neon' })).status).toBe(400);
    expect((await member.post('/api/plan/events', { name: 'x', from: '2026-11-18', to: '2026-11-18', kind: 'between', afterRowId: 9999 })).status).toBe(404);
    // A whole-days event never keeps a row.
    const trip = (await member.post('/api/plan/events', { name: 'Ting’s visit', from: '2026-11-16', to: '2026-11-17', away: false, afterRowId: lunch, color: 'blue' })).json;
    expect(trip).toMatchObject({ kind: 'days', afterRowId: null, color: 'blue' });

    // Drag: another day, top of the day.
    expect((await member.request('PUT', `/api/plan/events/${id}/position`, { date: '2026-11-19', afterRowId: null })).status).toBe(200);
    let ev = (await member.get(`/api/plan?${WEEK}`)).json.events.find((e: any) => e.id === id);
    expect(ev).toMatchObject({ from: '2026-11-19', to: '2026-11-19', afterRowId: null });
    expect((await member.request('PUT', `/api/plan/events/${trip.id}/position`, { date: '2026-11-19', afterRowId: lunch })).status).toBe(400);
    expect((await member.request('PUT', `/api/plan/events/9999/position`, { date: '2026-11-19', afterRowId: lunch })).status).toBe(404);

    // A row added later changes nothing; deleting the row it sits after moves it up one row.
    const snack = (await member.post('/api/plan/rows', { name: 'Snack' })).json;
    await member.request('PUT', `/api/plan/events/${id}/position`, { date: '2026-11-19', afterRowId: snack.id });
    await member.request('PUT', '/api/plan/rows/order', { ids: [breakfast, lunch, snack.id, dinner] });
    await member.del(`/api/plan/rows/${snack.id}`);
    ev = (await member.get(`/api/plan?${WEEK}`)).json.events.find((e: any) => e.id === id);
    expect(ev.afterRowId).toBe(lunch);
    // Deleting the first row puts it at the top of the day.
    await member.request('PUT', `/api/plan/events/${id}/position`, { date: '2026-11-19', afterRowId: breakfast });
    await member.del(`/api/plan/rows/${breakfast}`);
    ev = (await member.get(`/api/plan?${WEEK}`)).json.events.find((e: any) => e.id === id);
    expect(ev.afterRowId).toBeNull();

    // Edit back to a whole-days event: the row is dropped.
    await member.patch(`/api/plan/events/${id}`, { name: 'Massage - Beth', from: '2026-11-19', to: '2026-11-19', away: false, kind: 'days', afterRowId: lunch, time: '', color: 'pink' });
    ev = (await member.get(`/api/plan?${WEEK}`)).json.events.find((e: any) => e.id === id);
    expect(ev).toMatchObject({ kind: 'days', afterRowId: null, time: null, durationMin: null });
  });

  it('lists recently planned items without repeats', async () => {
    const { member, dinner } = await setup();
    const { id } = (await member.post('/api/recipes', recipeBody({ title: 'Steamed Egg' }))).json;
    await member.post('/api/plan/entries', { dates: ['2026-11-16'], rowId: dinner, recipeId: id });
    await member.post('/api/plan/entries', { dates: ['2026-11-17'], rowId: dinner, text: 'Leftovers' });
    await member.post('/api/plan/entries', { dates: ['2026-11-18'], rowId: dinner, recipeId: id });
    await member.post('/api/plan/entries', { dates: ['2026-11-19'], rowId: dinner, text: 'leftovers' });
    expect((await member.get('/api/plan/recent')).json).toEqual([
      { label: 'leftovers', recipeId: null, placeId: null },
      { label: 'Steamed Egg', recipeId: id, placeId: null },
    ]);
  });

  it('marks meals as eating out, and keeps the mark when moved, copied or repeated', async () => {
    const { member, dinner, lunch } = await setup();
    const { id } = (await member.post('/api/recipes', recipeBody({ title: 'Mapo Tofu' }))).json;
    const [yumCha] = (await member.post('/api/plan/entries', { dates: ['2026-11-16'], rowId: lunch, text: '飲茶', eatingOut: true })).json;
    expect(yumCha).toMatchObject({ label: '飲茶', eatingOut: true, placeId: expect.any(Number) });
    // A recipe is always cooked at home.
    expect((await member.post('/api/plan/entries', { dates: ['2026-11-16'], rowId: dinner, recipeId: id, eatingOut: true })).status).toBe(400);
    const [mapo] = (await member.post('/api/plan/entries', { dates: ['2026-11-16'], rowId: dinner, recipeId: id })).json;
    expect((await member.request('PUT', `/api/plan/entries/${mapo.id}/eating-out`, { eatingOut: true })).status).toBe(400);

    // Mark an existing typed meal, then undo it.
    const [pizza] = (await member.post('/api/plan/entries', { dates: ['2026-11-17'], rowId: dinner, text: 'PizzaHut' })).json;
    expect(pizza).toMatchObject({ eatingOut: false, placeId: null });
    expect((await member.request('PUT', `/api/plan/entries/${pizza.id}/eating-out`, { eatingOut: true })).status).toBe(200);
    await member.patch(`/api/plan/entries/${pizza.id}`, { date: '2026-11-18', rowId: dinner, copy: true });
    let entries = (await member.get(`/api/plan?${WEEK}`)).json.entries;
    expect(entries.filter((e: any) => e.label === 'PizzaHut').map((e: any) => [e.date, e.eatingOut])).toEqual([
      ['2026-11-17', true],
      ['2026-11-18', true],
    ]);
    await member.request('PUT', `/api/plan/entries/${pizza.id}/eating-out`, { eatingOut: false });
    entries = (await member.get(`/api/plan?${WEEK}`)).json.entries;
    expect(entries.find((e: any) => e.id === pizza.id)).toMatchObject({ eatingOut: false, placeId: null, label: 'PizzaHut' });
    expect((await member.request('PUT', '/api/plan/entries/99999/eating-out', { eatingOut: true })).status).toBe(404);

    // Recently planned remembers the place, and copying a week keeps it.
    const recent = (await member.get('/api/plan/recent')).json;
    expect(recent.find((r: any) => r.label === '飲茶')).toEqual({ label: '飲茶', recipeId: null, placeId: yumCha.placeId });
    await member.post('/api/plan/copy-week', { from: '2026-11-16', to: '2026-11-23' });
    const next = (await member.get('/api/plan?from=2026-11-23&to=2026-11-29')).json.entries;
    expect(next.find((e: any) => e.label === '飲茶').placeId).toBe(yumCha.placeId);
  });

  it('keeps one place per restaurant: same name joins it, rename shows everywhere, merge combines', async () => {
    const { member, dinner, lunch } = await setup();
    const [a] = (await member.post('/api/plan/entries', { dates: ['2026-11-16'], rowId: dinner, text: 'PizzaHut', eatingOut: true })).json;
    // "Pizza Hut" is the same place as "PizzaHut".
    const [b] = (await member.post('/api/plan/entries', { dates: ['2026-11-18'], rowId: dinner, text: 'pizza hut', eatingOut: true })).json;
    expect(b).toMatchObject({ placeId: a.placeId, label: 'PizzaHut' });
    // Pick an existing place by id.
    const [c] = (await member.post('/api/plan/entries', { dates: ['2026-11-19'], rowId: lunch, placeId: a.placeId })).json;
    expect(c.label).toBe('PizzaHut');
    expect((await member.post('/api/plan/entries', { dates: ['2026-11-19'], rowId: lunch, placeId: 9999 })).status).toBe(404);

    let list = (await member.get('/api/places')).json;
    expect(list).toEqual([{ id: a.placeId, name: 'PizzaHut', mapsUrl: null, timesEaten: 3, lastDate: '2026-11-19' }]);

    // Rename with a map link: every meal shows the new name.
    expect((await member.patch(`/api/places/${a.placeId}`, { name: 'Pizza Hut', mapsUrl: 'https://maps.app.goo.gl/abc' })).status).toBe(200);
    let entries = (await member.get(`/api/plan?${WEEK}`)).json.entries;
    expect(entries.map((e: any) => [e.label, e.mapsUrl])).toEqual([
      ['Pizza Hut', 'https://maps.app.goo.gl/abc'],
      ['Pizza Hut', 'https://maps.app.goo.gl/abc'],
      ['Pizza Hut', 'https://maps.app.goo.gl/abc'],
    ]);
    expect((await member.patch(`/api/places/${a.placeId}`, { name: 'Pizza Hut', mapsUrl: 'not a link' })).status).toBe(400);

    // A second place, then rename it onto the first: refused, merge instead.
    const other = (await member.post('/api/places', { name: '必勝客' })).json;
    expect(other).toMatchObject({ name: '必勝客', timesEaten: 0 });
    expect((await member.post('/api/places', { name: 'Pizza-Hut' })).status).toBe(409);
    await member.post('/api/plan/entries', { dates: ['2026-11-20'], rowId: dinner, placeId: other.id });
    expect((await member.patch(`/api/places/${other.id}`, { name: 'pizzahut' })).status).toBe(409);
    expect((await member.del(`/api/places/${other.id}`)).status).toBe(409);
    expect((await member.post(`/api/places/${other.id}/merge`, { into: other.id })).status).toBe(400);
    expect((await member.post(`/api/places/${other.id}/merge`, { into: a.placeId })).json.moved).toBe(1);
    list = (await member.get('/api/places')).json;
    expect(list.map((p: any) => [p.name, p.timesEaten])).toEqual([['Pizza Hut', 4]]);
    entries = (await member.get(`/api/plan?${WEEK}`)).json.entries;
    expect(entries.every((e: any) => e.label === 'Pizza Hut' && e.placeId === a.placeId)).toBe(true);

    // An unused place can be deleted.
    const unused = (await member.post('/api/places', { name: 'Panash' })).json;
    expect((await member.del(`/api/places/${unused.id}`)).status).toBe(200);
    expect((await member.get('/api/places')).json).toHaveLength(1);
  });

  it('gives a recipe’s cooking history from the plan', async () => {
    const { member, dinner, lunch } = await setup();
    const { id } = (await member.post('/api/recipes', recipeBody())).json;
    await member.post('/api/plan/entries', { dates: ['2026-11-09'], rowId: dinner, recipeId: id });
    await member.post('/api/plan/entries', { dates: ['2026-11-19'], rowId: lunch, recipeId: id });
    await member.post('/api/plan/entries', { dates: ['2024-01-01'], rowId: lunch, recipeId: id });
    const history = (await member.get(`/api/plan/history/${id}?today=2026-11-17`)).json;
    expect(history.days).toEqual([
      { date: '2026-11-09', row: 'Dinner' },
      { date: '2026-11-19', row: 'Lunch' },
    ]);
  });
});

describe('household settings and holidays', () => {
  it('stores week start and holiday calendars, and lists public holidays', async () => {
    const { member } = await setup();
    expect((await member.patch('/api/settings', { holidayCalendars: ['XX'] })).status).toBe(400);
    expect((await member.patch('/api/settings', { holidayCalendars: ['CA-ZZ'] })).status).toBe(400);
    const saved = await member.patch('/api/settings', { weekStart: 'sunday', holidayCalendars: ['CA-ON', 'HK'] });
    expect(saved.json).toMatchObject({ weekStart: 'sunday', holidayCalendars: ['CA-ON', 'HK'] });

    const view = (await member.get('/api/plan?from=2026-12-20&to=2026-12-31')).json;
    expect(view.weekStart).toBe('sunday');
    expect(view.holidays).toEqual([
      { date: '2026-12-25', name: 'Christmas Day', calendar: 'CA-ON, HK' },
      { date: '2026-12-26', name: 'Boxing Day', calendar: 'CA-ON, HK' },
    ]);

    await member.patch('/api/settings', { hiddenHolidays: ['2026-12-26'], extraHolidays: [{ date: '2026-12-31', name: 'Family reunion' }] });
    const after = (await member.get('/api/plan?from=2026-12-20&to=2026-12-31')).json.holidays;
    expect(after.map((h: any) => [h.date, h.name])).toEqual([
      ['2026-12-25', 'Christmas Day'],
      ['2026-12-31', 'Family reunion'],
    ]);

    // The same holiday hidden twice is stored once.
    const twice = await member.patch('/api/settings', { hiddenHolidays: ['2026-12-26', '2026-12-26'], holidayCalendars: ['HK', 'HK'] });
    expect(twice.json).toMatchObject({ hiddenHolidays: ['2026-12-26'], holidayCalendars: ['HK'] });
  });

  it('names event colours; blank names are dropped, and the plan carries them', async () => {
    const { member } = await setup();
    expect((await member.get('/api/settings')).json.eventColorNames).toEqual({});
    expect((await member.patch('/api/settings', { eventColorNames: { purple: 'Nope' } })).status).toBe(400);
    expect((await member.patch('/api/settings', { eventColorNames: { red: 'x'.repeat(25) } })).status).toBe(400);
    const saved = await member.patch('/api/settings', { eventColorNames: { red: '  Important ', blue: 'Kids', teal: '   ' } });
    expect(saved.json.eventColorNames).toEqual({ red: 'Important', blue: 'Kids' });
    // Other settings are left alone.
    await member.patch('/api/settings', { weekStart: 'sunday' });
    const view = (await member.get('/api/plan?from=2026-12-20&to=2026-12-26')).json;
    expect(view.eventColorNames).toEqual({ red: 'Important', blue: 'Kids' });
  });

  it('lists countries with their regions for the picker', async () => {
    const { member } = await setup();
    const options = (await member.get('/api/settings/calendars')).json;
    const canada = options.find((o: any) => o.code === 'CA');
    expect(canada.regions).toContainEqual({ code: 'CA-ON', name: 'Ontario' });
    expect(options.find((o: any) => o.code === 'HK')).toBeTruthy();
  });

  it('refuses ranges that are too long or malformed', async () => {
    const { member } = await setup();
    expect((await member.get('/api/plan?from=2026-01-01&to=2026-06-01')).status).toBe(400);
    expect((await member.get('/api/plan?from=nope&to=2026-06-01')).status).toBe(400);
  });

  it('labels an event’s time and length', () => {
    expect(formatDuration(45)).toBe('45 min');
    expect(formatDuration(60)).toBe('1 h');
    expect(formatDuration(150)).toBe('2 h 30 min');
    expect(eventTimeLabel({ time: '14:15', durationMin: 60 })).toBe('14:15–15:15');
    expect(eventTimeLabel({ time: '23:30', durationMin: 90 })).toBe('23:30–01:00');
    expect(eventTimeLabel({ time: null, durationMin: 90 })).toBe('1 h 30 min');
    expect(eventTimeLabel({ time: '09:05', durationMin: null })).toBe('09:05');
    expect(eventTimeLabel({ time: null, durationMin: null })).toBeNull();
  });
});
