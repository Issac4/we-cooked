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

  // The logo is the expand button: no separate button, and the icons start right under it.
  const logo = sidebar.getByRole('button', { name: 'Expand sidebar' });
  await expect(logo).toHaveCount(1);
  await expect(sidebar.getByRole('link', { name: 'We Cooked' })).toHaveCount(0);
  const logoBox = (await logo.boundingBox())!;
  expect(logoBox.y - (await sidebar.boundingBox())!.y).toBeLessThan(30);
  const recipesBox = (await sidebar.getByRole('link', { name: 'Recipes' }).boundingBox())!;
  expect(recipesBox.y - (logoBox.y + logoBox.height)).toBeLessThan(30);

  // Hovering swaps the logo for the expand icon, in the same spot; moving away swaps it back.
  const [pot, expandIcon] = [logo.locator(':scope > span').nth(0), logo.locator(':scope > span').nth(1)];
  await expect(expandIcon).toHaveCSS('opacity', '0');
  await logo.hover();
  await expect(expandIcon).toHaveCSS('opacity', '1');
  await expect(pot).toHaveCSS('opacity', '0');
  expect(await logo.boundingBox()).toEqual(logoBox);
  expect((await sidebar.getByRole('link', { name: 'Recipes' }).boundingBox())!.y).toBe(recipesBox.y);
  await shot(page, 'sidebar-collapsed-logo-hover');
  await page.mouse.move(600, 400);
  await expect(expandIcon).toHaveCSS('opacity', '0');
  await expect(pot).toHaveCSS('opacity', '1');

  // Icons still go places; the choice survives a reload.
  await sidebar.getByRole('link', { name: 'Household settings' }).click();
  await expect(page).toHaveURL(/\/settings$/);
  await page.reload();
  await expect(logo).toBeVisible();

  // Keyboard: Tab reaches the logo, which shows the expand icon; Enter expands.
  await page.keyboard.press('Tab');
  await expect(logo).toBeFocused();
  await expect(expandIcon).toHaveCSS('opacity', '1');
  await expect(pot).toHaveCSS('opacity', '0');
  await page.keyboard.press('Enter');
  await expect(sidebar.getByRole('button', { name: 'Collapse sidebar' })).toBeVisible();
  await expect(sidebar.getByRole('link', { name: 'We Cooked' })).toBeVisible();
  await sidebar.getByRole('button', { name: 'Collapse sidebar' }).click();

  await sidebar.getByRole('link', { name: 'Collections' }).click();
  await expect(page.getByRole('heading', { name: 'Collections', level: 1 })).toBeVisible();

  // On Recipes, the Filters icon opens the full column.
  await sidebar.getByRole('link', { name: 'Recipes' }).click();
  await sidebar.getByRole('button', { name: 'Filters' }).click();
  await expect(sidebar.getByRole('heading', { name: 'Filters' })).toBeVisible();
  await expect(sidebar.getByRole('button', { name: 'Collapse sidebar' })).toBeVisible();
  await page.reload();
  await expect(sidebar.getByRole('heading', { name: 'Filters' })).toBeVisible();

  // Clicking the logo expands the column; while collapsed it no longer goes to Recipes.
  await sidebar.getByRole('button', { name: 'Collapse sidebar' }).click();
  await page.goto('/collections');
  await logo.click();
  await expect(sidebar.getByRole('button', { name: 'Collapse sidebar' })).toBeVisible();
  await expect(page).toHaveURL(/\/collections$/);
});
