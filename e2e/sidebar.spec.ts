import { expect, test } from '@playwright/test';
import { newMember, shot, SAME_ORIGIN } from './helpers';

test('the left column collapses to icons, is remembered, and expands again', async ({ browser }) => {
  const page = (await newMember(browser, 'Narrow screen', 'member-password-1', { viewport: { width: 1280, height: 800 } })).page;
  await page.request.post('/api/plan/entries', { headers: SAME_ORIGIN, data: { dates: ['2026-12-01'], rowId: 1, text: 'Toast' } });
  await page.goto('/plan?week=2026-11-30');
  const sidebar = page.getByRole('complementary', { name: 'Sidebar' });
  await expect(sidebar.getByRole('heading', { name: 'Filters' })).toBeVisible();
  const wide = (await sidebar.boundingBox())!.width;
  await shot(page, 'sidebar-expanded');

  await sidebar.getByRole('button', { name: 'Collapse sidebar' }).click();
  await expect(sidebar.getByRole('heading', { name: 'Filters' })).toHaveCount(0);
  expect((await sidebar.boundingBox())!.width).toBeLessThan(80);
  expect(wide).toBeGreaterThan(200);
  // The week fits without scrolling sideways.
  const grid = page.locator('.overflow-x-auto').first();
  expect(await grid.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  await shot(page, 'sidebar-collapsed-plan');

  // Icons still go places; the choice survives a reload.
  await sidebar.getByRole('link', { name: 'Household settings' }).click();
  await expect(page).toHaveURL(/\/settings$/);
  await page.reload();
  await expect(sidebar.getByRole('button', { name: 'Expand sidebar' })).toBeVisible();
  await sidebar.getByRole('link', { name: 'Collections' }).click();
  await expect(page.getByRole('heading', { name: 'Collections', level: 1 })).toBeVisible();

  // On Recipes, the Filters icon opens the full column.
  await sidebar.getByRole('link', { name: 'Recipes' }).click();
  await sidebar.getByRole('button', { name: 'Filters' }).click();
  await expect(sidebar.getByRole('heading', { name: 'Filters' })).toBeVisible();
  await expect(sidebar.getByRole('button', { name: 'Collapse sidebar' })).toBeVisible();
  await page.reload();
  await expect(sidebar.getByRole('heading', { name: 'Filters' })).toBeVisible();
});
