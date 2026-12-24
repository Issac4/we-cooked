import { expect, test, type Locator, type Page } from '@playwright/test';
import { newMember, SAME_ORIGIN } from './helpers';

const DAY = '2027-03-10';
const LONG = '蜜糖豉油雞翼配糯米釀蓮藕餅';
const LONG_ROW = 'Midafternoonsnacks';

/** "18px / 28px", as the scale in web/src/index.css is written. */
const size = (l: Locator) => l.evaluate((el) => `${getComputedStyle(el).fontSize} / ${getComputedStyle(el).lineHeight}`);

async function expectNoSidewaysScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
}

test('text sizes: recipe, meal plan and shopping list follow the scale and fit a phone', async ({ browser }) => {
  const { page } = await newMember(browser, 'Big reader', 'member-password-1', { viewport: { width: 390, height: 844 } });
  const post = async (path: string, data: object) => {
    const res = await page.request.post(path, { headers: SAME_ORIGIN, data });
    expect(res.status()).toBe(201);
    return res.json();
  };
  const ingredients = [{ name: '', items: [{ name: '蠔油', quantity: 2, unit: 'tablespoons', note: '' }] }];
  const { id } = await post('/api/recipes', { title: LONG, ingredients, steps: [{ section: 'cooking', text: 'Simmer slowly.', timerMins: 5 }] });
  const rows: { id: number; name: string }[] = (await (await page.request.get(`/api/plan?from=${DAY}&to=${DAY}`)).json()).rows;
  await post('/api/plan/entries', { dates: [DAY], rowId: rows.find((r) => r.name === 'Breakfast')!.id, recipeId: id });
  // One long word, wider than the week grid's name column.
  await post('/api/plan/rows', { name: LONG_ROW });
  await post('/api/plan/events', { name: 'Appointment', from: DAY, to: DAY, away: false, kind: 'between', afterRowId: rows[0]!.id, time: '14:15', durationMin: 60 });

  await page.goto(`/recipes/${id}`);
  expect(await size(page.locator('body'))).toBe('16px / 24px');
  expect(await size(page.getByRole('heading', { name: LONG }))).toBe('32px / 40px');
  expect(await size(page.getByRole('heading', { name: 'Ingredients' }))).toBe('22px / 30px');
  const amount = page.getByText('2 tablespoons');
  const name = page.getByText('蠔油');
  expect(await size(name)).toBe('18px / 28px');
  expect(await size(page.getByText('Simmer slowly.'))).toBe('18px / 30px');
  expect(await size(page.getByRole('button', { name: 'Start 5 min timer' }))).toBe('14px / 20px');
  // A long unit pushes the name along instead of running into it.
  const amountText = await amount.evaluate((el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    return range.getBoundingClientRect().right;
  });
  expect(amountText).toBeLessThan((await name.boundingBox())!.x);
  await expectNoSidewaysScroll(page);

  await page.goto(`/plan/shopping?week=${DAY}`);
  expect(await size(page.getByText('蠔油', { exact: true }))).toBe('16px / 24px');
  expect(await size(page.getByRole('heading', { name: 'To buy' }))).toBe('12px / 16px');
  expect(await size(page.getByRole('button', { name: 'Usually at home' }))).toBe('14px / 20px');
  await expectNoSidewaysScroll(page);

  await page.goto(`/plan?week=${DAY}`);
  await expect(page.getByRole('link', { name: LONG })).toBeVisible();
  await expectNoSidewaysScroll(page);
  // On the phone's day cards a long row name wraps instead of running into the meals.
  expect(
    await page
      .getByText(LONG_ROW, { exact: true })
      .first()
      .evaluate((el) => el.scrollWidth - el.clientWidth),
  ).toBeLessThanOrEqual(0);
  await page.goto('/settings');
  await expect(page.getByLabel('Lavender means')).toBeVisible();
  await expectNoSidewaysScroll(page);

  // The key's setup box is the narrowest place with tabs; they wrap instead of running out of it.
  await page.goto('/me');
  await page.getByLabel('Name', { exact: true }).fill('Tablet');
  await page.getByRole('button', { name: 'Create key' }).click();
  const tabs = page.getByRole('tablist', { name: 'Connect an agent' });
  await expect(tabs).toBeVisible();
  expect(await tabs.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);

  // Computer: everything in the week grid stays inside its column, and it fits beside the collapsed sidebar.
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`/plan?week=${DAY}`);
  // With the sidebar open the columns are at their narrowest; the event's time still fits on one line.
  expect((await page.getByText('14:15–15:15').boundingBox())!.height).toBe(20);
  await page.getByRole('button', { name: 'Collapse sidebar' }).click();
  await page.getByRole('button', { name: 'Edit week' }).click();
  expect(await size(page.getByRole('link', { name: LONG }))).toBe('14px / 20px');
  expect(await size(page.getByText('Breakfast', { exact: true }))).toBe('16px / 24px');
  expect(await size(page.getByText('10', { exact: true }))).toBe('20px / 28px');
  for (const row of ['Breakfast', LONG_ROW]) {
    const column = (await page.getByText(row, { exact: true }).locator('xpath=../..').boundingBox())!;
    const menu = (await page.getByRole('button', { name: `Options for row ${row}` }).boundingBox())!;
    expect(menu.x + menu.width).toBeLessThanOrEqual(column.x + column.width);
  }
  const grid = page.locator('.overflow-x-auto').filter({ hasText: 'Breakfast' });
  expect(await grid.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
  await page.context().close();
});
