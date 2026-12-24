import { expect, test } from '@playwright/test';
import { holdRequests, newMember, shot, SAME_ORIGIN } from './helpers';

// Wed–Fri, so they sit in one week whether it starts on Sunday or Monday.
const WED = '2027-06-09';

test('shopping list: counts meals, keeps staples unticked, copies ticked items', async ({ browser }) => {
  const { page } = await newMember(browser, 'Shopper', 'member-password-1', { viewport: { width: 1280, height: 1000 } });
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  const ing = (name: string, quantity: number | null, unit: string, note = '') => ({ name, quantity, unit, note });
  const recipe = async (title: string, items: ReturnType<typeof ing>[]) =>
    (await (await page.request.post('/api/recipes', { headers: SAME_ORIGIN, data: { title, ingredients: [{ name: '', items }], steps: [{ section: 'cooking', text: 'Cook.' }] } })).json())
      .id as number;
  const tacos = await recipe('牛肉夾餅', [ing('牛肉', 200, 'g'), ing('生抽', 15, 'ml'), ing('車打芝士碎', 140, 'g', '可選'), ing('水', 160, 'ml')]);
  const stirFry = await recipe('黑椒牛肉', [ing('牛肉', null, '適量'), ing('生抽', 15, 'ml'), ing('青紅椒', null, '適量')]);
  const rows: { id: number; name: string }[] = (await (await page.request.get(`/api/plan?from=${WED}&to=${WED}`)).json()).rows;
  const dinner = rows.find((r) => r.name === 'Dinner')!.id;
  await page.request.post('/api/plan/entries', { headers: SAME_ORIGIN, data: { dates: [WED], rowId: dinner, recipeId: tacos } });
  await page.request.post('/api/plan/entries', { headers: SAME_ORIGIN, data: { dates: ['2027-06-10'], rowId: dinner, recipeId: stirFry } });
  await page.request.post('/api/plan/entries', { headers: SAME_ORIGIN, data: { dates: [WED, '2027-06-10', '2027-06-11'], rowId: dinner, text: '菜' } });

  await page.goto(`/plan?week=${WED}`);
  await page.getByRole('link', { name: 'Shopping list' }).click();
  await expect(page.getByRole('heading', { name: 'Shopping list' })).toBeVisible();
  await expect(page.getByText('From 2 planned meals with a recipe')).toBeVisible();

  const toBuy = page.getByRole('region', { name: 'To buy' });
  await expect(toBuy.getByRole('checkbox', { name: '牛肉 × 2' })).toBeChecked();
  await expect(toBuy.getByText('Wed dinner 牛肉夾餅 (200 g), Thu dinner 黑椒牛肉')).toBeVisible();
  // Optional ingredients start unticked; water is never listed.
  await expect(toBuy.getByRole('checkbox', { name: '車打芝士碎' })).not.toBeChecked();
  await expect(page.getByText('水', { exact: true })).toHaveCount(0);
  // Typed meals are grouped and start unticked.
  const typed = page.getByRole('region', { name: 'Meals without a recipe' });
  await expect(typed.getByText('Wed, Thu, Fri dinner')).toBeVisible();
  await expect(typed.getByRole('checkbox', { name: '菜 × 3' })).not.toBeChecked();

  // 生抽 is usually at home: it moves to "Check you still have", unticked, and stays that way.
  const markSoy = () => toBuy.getByRole('listitem').filter({ hasText: '生抽' }).getByRole('button', { name: 'Usually at home' }).click();
  await markSoy();
  const check = page.getByRole('region', { name: 'Check you still have' });
  // A slip can be undone from the notice.
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(toBuy.getByRole('checkbox', { name: '生抽 × 2' })).toBeChecked();
  await expect(check).toHaveCount(0);
  await markSoy();
  await expect(check.getByRole('checkbox', { name: '生抽 × 2' })).not.toBeChecked();
  await expect(toBuy.getByText('生抽')).toHaveCount(0);

  await toBuy.getByRole('checkbox', { name: '青紅椒' }).uncheck();
  await typed.getByRole('checkbox', { name: '菜 × 3' }).check();
  // The Copy bar stays on screen at the top of the list too.
  await page.mouse.wheel(0, -2000);
  await expect(page.getByRole('button', { name: 'Copy list (2)' })).toBeInViewport();
  await shot(page, 'shopping-list');
  await page.getByRole('button', { name: 'Copy list (2)' }).click();
  await expect(page.getByText('Copied 2 items')).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('牛肉 × 2\n菜 × 3');

  // Ticks are remembered on this device; the staple is remembered for the household.
  await page.reload();
  await expect(typed.getByRole('checkbox', { name: '菜 × 3' })).toBeChecked();
  await expect(toBuy.getByRole('checkbox', { name: '青紅椒' })).not.toBeChecked();
  await check.getByRole('button', { name: 'Not usually at home' }).click();
  await expect(toBuy.getByRole('checkbox', { name: '生抽 × 2' })).toBeChecked();
  await expect(check).toHaveCount(0);

  // A mistyped week in the address falls back to this week instead of breaking the page.
  await page.goto('/plan/shopping?week=foo');
  await expect(page.getByRole('heading', { name: 'Shopping list' })).toBeVisible();
  await page.goto('/plan?week=2027-13-45');
  await expect(page.getByRole('heading', { name: 'Meal plan' })).toBeVisible();
  await page.goto(`/plan/shopping?week=${WED}`);

  // A week with nothing planned says so.
  await page.getByRole('button', { name: 'Next week' }).click();
  await expect(page.getByText('Nothing to shop for this week yet.')).toBeVisible();
});

test('shopping list on a phone', async ({ browser }) => {
  const { page } = await newMember(browser, 'Phone shopper', 'member-password-1', { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await page.goto(`/plan/shopping?week=${WED}`);
  await expect(page.getByRole('checkbox', { name: '牛肉 × 2' })).toBeVisible();
  // The Copy bar sits above the phone's menu bar, not under it.
  const bar = (await page.getByRole('group', { name: 'Copy or share the list' }).boundingBox())!;
  const nav = (await page.getByRole('navigation').last().boundingBox())!;
  expect(bar.y + bar.height).toBeLessThanOrEqual(nav.y);
  await page.getByRole('button', { name: /Copy list/ }).click();
  await shot(page, 'shopping-list-phone');
});

test('shopping list: select all or none, and shop for some days', async ({ browser }) => {
  const { page } = await newMember(browser, 'Day shopper', 'member-password-1', { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  // A week no other test plans in; Wed–Fri again.
  const [wed, thu, fri] = ['2027-09-15', '2027-09-16', '2027-09-17'];
  const ing = (name: string, quantity: number, unit: string, note = '') => ({ name, quantity, unit, note });
  const recipe = async (title: string, items: ReturnType<typeof ing>[]) =>
    (await (await page.request.post('/api/recipes', { headers: SAME_ORIGIN, data: { title, ingredients: [{ name: '', items }], steps: [{ section: 'cooking', text: 'Cook.' }] } })).json())
      .id as number;
  const pie = await recipe('Leek pie (days)', [ing('Leek', 2, ''), ing('Day salt', 1, 'tsp'), ing('Chives', 5, 'g', 'optional')]);
  const soup = await recipe('Leek soup (days)', [ing('Leek', 3, ''), ing('Cream', 100, 'ml')]);
  const rows: { id: number; name: string }[] = (await (await page.request.get(`/api/plan?from=${wed}&to=${wed}`)).json()).rows;
  const dinner = rows.find((r) => r.name === 'Dinner')!.id;
  const plan = (data: object) => page.request.post('/api/plan/entries', { headers: SAME_ORIGIN, data: { rowId: dinner, ...data } });
  await plan({ dates: [wed], recipeId: pie });
  await plan({ dates: [thu], recipeId: soup });
  await plan({ dates: [wed, fri], text: 'Greens' });
  await page.request.put('/api/plan/staples', { headers: SAME_ORIGIN, data: { name: 'Day salt', staple: true } });

  await page.goto(`/plan/shopping?week=${wed}`);
  const box = (name: string) => page.getByRole('checkbox', { name, exact: true });
  const copy = (n: number) => page.getByRole('button', { name: `Copy list (${n})` });
  await expect(copy(2)).toBeVisible();

  // All means everything: staples, optional and typed items too. Remembered like any tick.
  await page.getByRole('button', { name: 'Select all' }).click();
  await expect(copy(5)).toBeVisible();
  for (const name of ['Leek × 2', 'Cream', 'Chives', 'Day salt', 'Greens × 2']) await expect(box(name)).toBeChecked();
  await page.reload();
  await expect(copy(5)).toBeVisible();
  await page.getByRole('button', { name: 'Select none' }).click();
  await expect(copy(0)).toBeDisabled();
  await page.reload();
  await expect(copy(0)).toBeDisabled();
  await page.getByRole('button', { name: 'Select all' }).click();

  // Every day is chosen at first. Without Wednesday: fewer items, counts and meals.
  const day = (name: string) => page.getByRole('group', { name: 'Days to shop for' }).getByRole('button', { name });
  await expect(page.getByRole('group', { name: 'Days to shop for' }).getByRole('button', { pressed: true })).toHaveCount(7);
  await day('Wednesday 15 Sep').click();
  await expect(page.getByText('From 1 planned meal with a recipe')).toBeVisible();
  await expect(page.getByText('Thu dinner Leek soup (days) (3)', { exact: true })).toBeVisible();
  await expect(box('Chives')).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Check you still have' })).toHaveCount(0);
  await shot(page, 'shopping-list-days-phone');
  await copy(3).click();
  await expect(page.getByText('Copied 3 items')).toBeVisible();
  expect((await page.evaluate(() => navigator.clipboard.readText())).split('\n').sort()).toEqual(['Cream', 'Greens', 'Leek']);

  // None only unticks what is on show: Wednesday's own items keep their ticks.
  await page.getByRole('button', { name: 'Select none' }).click();
  await expect(copy(0)).toBeVisible();
  // The choice survives a reload.
  await page.reload();
  await expect(day('Wednesday 15 Sep')).toHaveAttribute('aria-pressed', 'false');
  await page.getByRole('button', { name: 'All days' }).click();
  await expect(box('Chives')).toBeChecked();
  await expect(box('Leek × 2')).not.toBeChecked();

  // No day, then a day with nothing planned, then another week, which starts with every day.
  await page.getByRole('button', { name: 'Clear days' }).click();
  await expect(page.getByText('Choose at least one day to see what to buy.')).toBeVisible();
  await day('Tuesday 14 Sep').click();
  await expect(page.getByText('Nothing to shop for on the chosen days.')).toBeVisible();
  await page.getByRole('button', { name: 'Next week' }).click();
  await expect(page.getByText('Nothing to shop for this week yet.')).toBeVisible();
  await page.getByRole('button', { name: 'Previous week' }).click();
  await expect(page.getByRole('group', { name: 'Days to shop for' }).getByRole('button', { pressed: true })).toHaveCount(7);
});

test('shopping list: Select none leaves other days alone, and nothing can be ticked while another week loads', async ({ browser }) => {
  const { page } = await newMember(browser, 'Careful shopper', 'member-password-1');
  // A week no other test plans in. Basil is optional on Wednesday but needed on Thursday.
  const [wed, thu] = ['2027-10-13', '2027-10-14'];
  const rows: { id: number; name: string }[] = (await (await page.request.get(`/api/plan?from=${wed}&to=${wed}`)).json()).rows;
  const rowId = rows.find((r) => r.name === 'Dinner')!.id;
  for (const [title, date, note] of [
    ['Basil toast (careful)', wed, 'optional'],
    ['Basil pasta (careful)', thu, ''],
  ]) {
    const data = { title, ingredients: [{ name: '', items: [{ name: 'Basil', quantity: 5, unit: 'g', note }] }], steps: [{ section: 'cooking', text: 'Cook.' }] };
    const recipeId = (await (await page.request.post('/api/recipes', { headers: SAME_ORIGIN, data })).json()).id;
    await page.request.post('/api/plan/entries', { headers: SAME_ORIGIN, data: { dates: [date], rowId, recipeId } });
  }

  await page.goto(`/plan/shopping?week=${wed}&days=${wed}`);
  await expect(page.getByRole('checkbox', { name: 'Basil' })).not.toBeChecked();
  await page.getByRole('button', { name: 'Select none' }).click();
  await page.getByRole('button', { name: 'All days' }).click();
  const basil = page.getByRole('checkbox', { name: 'Basil × 2' });
  await expect(basil).toBeChecked();

  const { release } = await holdRequests(page, /\/api\/plan\/shopping/);
  await page.getByRole('button', { name: 'Next week' }).click();
  await expect(basil).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Usually at home' })).toBeDisabled();
  for (const name of ['Select all', 'Select none', 'Copy list (1)']) await expect(page.getByRole('button', { name })).toBeDisabled();
  release();
  await expect(page.getByText('Nothing to shop for this week yet.')).toBeVisible();
});
