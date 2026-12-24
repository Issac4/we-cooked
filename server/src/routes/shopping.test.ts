import { describe, expect, it } from 'vitest';
import { createMember, makeTestApp, recipeBody } from '../test/helpers.js';

const WEEK = 'from=2026-11-15&to=2026-11-21';

async function setup() {
  const t = makeTestApp();
  const { member } = await createMember(t.app, 'Issac');
  const rows = (await member.get(`/api/plan?${WEEK}`)).json.rows;
  const rowId = (name: string) => rows.find((r: any) => r.name === name).id as number;
  return { ...t, member, lunch: rowId('Lunch'), dinner: rowId('Dinner') };
}

describe('shopping list', () => {
  it('counts each ingredient once per meal, says which meals, and groups typed meals', async () => {
    const { member, lunch, dinner } = await setup();
    const pepper = (
      await member.post(
        '/api/recipes',
        recipeBody({
          title: '黑椒牛肉',
          ingredients: [
            {
              name: '主料',
              items: [
                { quantity: null, unit: '適量', name: '牛肉', note: '' },
                { quantity: 125, unit: 'ml', name: '水', note: '' },
              ],
            },
            { name: '醃料', items: [{ quantity: 15, unit: 'ml', name: '生抽', note: '' }] },
            {
              name: '醬汁',
              items: [
                { quantity: 15, unit: 'ml', name: '生抽 ', note: '' },
                { quantity: 2.5, unit: 'ml', name: '楓糖漿', note: '可選' },
              ],
            },
          ],
        }),
      )
    ).json.id;
    const peppers = (
      await member.post(
        '/api/recipes',
        recipeBody({
          title: '彩椒炒牛肉',
          ingredients: [
            {
              name: '',
              items: [
                { quantity: 200, unit: 'g', name: '牛肉', note: '' },
                { quantity: 1, unit: 'tbsp', name: '楓糖漿', note: '' },
                { quantity: null, unit: '適量', name: 'Water', note: '' },
              ],
            },
          ],
        }),
      )
    ).json.id;
    await member.post('/api/plan/entries', { dates: ['2026-11-17'], rowId: dinner, recipeId: pepper });
    await member.post('/api/plan/entries', { dates: ['2026-11-21'], rowId: dinner, recipeId: peppers });
    await member.post('/api/plan/entries', { dates: ['2026-11-18', '2026-11-19', '2026-11-20'], rowId: dinner, text: '菜' });
    await member.post('/api/plan/entries', { dates: ['2026-11-16'], rowId: lunch, text: ' 菜' });
    // Eating out and away days are not shopped for.
    await member.post('/api/plan/entries', { dates: ['2026-11-16'], rowId: dinner, text: 'PizzaHut', eatingOut: true });
    await member.post('/api/plan/events', { name: 'Away', from: '2026-11-15', to: '2026-11-15', away: true });
    await member.post('/api/plan/entries', { dates: ['2026-11-15'], rowId: dinner, recipeId: pepper });

    const list = (await member.get(`/api/plan/shopping?${WEEK}`)).json;
    expect(list.meals).toBe(2);
    expect(list.mealsByDay).toEqual({ '2026-11-17': 1, '2026-11-21': 1 });
    expect(list.items.map((i: any) => i.name)).toEqual(['牛肉', '楓糖漿', '生抽']);
    const byName = Object.fromEntries(list.items.map((i: any) => [i.name, i]));
    expect(byName['牛肉'].uses).toEqual([
      { date: '2026-11-17', row: 'Dinner', title: '黑椒牛肉', amount: '', optional: false },
      { date: '2026-11-21', row: 'Dinner', title: '彩椒炒牛肉', amount: '200 g', optional: false },
    ]);
    // Listed twice in one recipe: one use, amounts joined.
    expect(byName['生抽'].uses).toEqual([{ date: '2026-11-17', row: 'Dinner', title: '黑椒牛肉', amount: '15 ml + 15 ml', optional: false }]);
    // Optional in one recipe but needed in another: not optional.
    expect(byName['楓糖漿'].optional).toBe(false);
    expect(byName['楓糖漿'].uses.map((u: any) => u.optional)).toEqual([true, false]);
    expect(byName['生抽'].optional).toBe(false);
    expect(list.typed).toEqual([
      {
        name: '菜',
        slots: [
          { date: '2026-11-16', row: 'Lunch' },
          { date: '2026-11-18', row: 'Dinner' },
          { date: '2026-11-19', row: 'Dinner' },
          { date: '2026-11-20', row: 'Dinner' },
        ],
      },
    ]);
  });

  it('marks optional-only ingredients, and remembers staples for the household', async () => {
    const { member, dinner } = await setup();
    const id = (
      await member.post(
        '/api/recipes',
        recipeBody({
          title: 'Tacos',
          ingredients: [
            {
              name: '',
              items: [
                { quantity: 140, unit: 'g', name: '車打芝士碎', note: '可選' },
                { quantity: 1, unit: 'tsp', name: 'Salt', note: '' },
              ],
            },
          ],
        }),
      )
    ).json.id;
    await member.post('/api/plan/entries', { dates: ['2026-11-17'], rowId: dinner, recipeId: id });

    expect((await member.request('PUT', '/api/plan/staples', { name: 'salt', staple: true })).json).toEqual({ staples: ['salt'] });
    // Same name in another case replaces it rather than adding a second.
    expect((await member.request('PUT', '/api/plan/staples', { name: 'Salt', staple: true })).json).toEqual({ staples: ['Salt'] });
    const list = (await member.get(`/api/plan/shopping?${WEEK}`)).json;
    expect(list.items).toEqual([expect.objectContaining({ name: '車打芝士碎', staple: false, optional: true }), expect.objectContaining({ name: 'Salt', staple: true, optional: false })]);
    expect((await member.get('/api/settings')).json.staples).toEqual(['Salt']);
    expect((await member.request('PUT', '/api/plan/staples', { name: 'SALT', staple: false })).json).toEqual({ staples: [] });
    expect((await member.request('PUT', '/api/plan/staples', { name: '', staple: true })).status).toBe(400);

    // At the limit, a new staple is refused rather than breaking the settings; unmarking still works.
    const full = Array.from({ length: 1000 }, (_, i) => `item ${i}`);
    expect((await member.patch('/api/settings', { staples: full })).status).toBe(200);
    expect((await member.request('PUT', '/api/plan/staples', { name: 'one more', staple: true })).status).toBe(400);
    expect((await member.request('PUT', '/api/plan/staples', { name: 'item 0', staple: true })).status).toBe(200);
    expect((await member.request('PUT', '/api/plan/staples', { name: 'item 1', staple: false })).json.staples).toHaveLength(999);
    expect((await member.get('/api/settings')).json.weekStart).toBe('monday');
  });

  it('is empty for a week with nothing planned, and refuses bad ranges', async () => {
    const { member } = await setup();
    expect((await member.get(`/api/plan/shopping?${WEEK}`)).json).toEqual({ from: '2026-11-15', to: '2026-11-21', meals: 0, mealsByDay: {}, items: [], typed: [] });
    expect((await member.get('/api/plan/shopping?from=2026-01-01&to=2026-06-01')).status).toBe(400);
  });
});
