import { expect, test, type Page } from '@playwright/test';
import { newMember, shot, SAME_ORIGIN } from './helpers';

test('the left column collapses to icons, is remembered, and expands again', async ({ browser }) => {
  const page = (await newMember(browser, 'Narrow screen', 'member-password-1', { viewport: { width: 1280, height: 800 } })).page;
  await page.request.post('/api/plan/entries', { headers: SAME_ORIGIN, data: { dates: ['2026-12-01'], rowId: 1, text: 'Toast' } });
  await page.goto('/plan?week=2026-11-30');
  const sidebar = page.getByRole('complementary', { name: 'Sidebar' });
  await expect(sidebar.getByRole('heading', { name: 'Collections' })).toBeVisible();
  const wide = (await sidebar.boundingBox())!.width;
  await shot(page, 'sidebar-expanded');

  await sidebar.getByRole('button', { name: 'Collapse sidebar' }).click();
  await expect(sidebar.getByRole('heading', { name: 'Collections' })).toHaveCount(0);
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

test.describe.serial('filters and the way back to the list', () => {
  let page: Page;
  let recipeId = 0;
  let tagId = 0;
  let collectionId = 0;

  const filters = () => page.getByRole('complementary', { name: 'Sidebar' }).getByRole('heading', { name: 'Filters' });
  const backLink = () => page.getByRole('main').getByRole('link', { name: 'All recipes' });
  const filteredList = () => `/?tags=${tagId}&q=turnip&sort=title&collection=${collectionId}`;
  /** Opens the recipe the way people do: by clicking it in the filtered list. */
  const openFromFilteredList = async () => {
    await page.goto(filteredList());
    await page
      .getByRole('main')
      .getByRole('link', { name: /Turnip Cake/ })
      .click();
    await expect(page.getByRole('heading', { name: 'Turnip Cake', level: 1 })).toBeVisible();
  };

  test.beforeAll(async ({ browser }) => {
    page = (await newMember(browser, 'Filter fan', 'member-password-1', { viewport: { width: 1280, height: 800 } })).page;
    const groups: { tags: { id: number; name: string }[] }[] = await (await page.request.get('/api/tags')).json();
    tagId = groups.flatMap((g) => g.tags).find((t) => t.name === 'Breakfast')!.id;
    const recipe = await page.request.post('/api/recipes', { headers: SAME_ORIGIN, data: { title: 'Turnip Cake', steps: [{ section: 'cooking', text: 'Steam it.' }], tagIds: [tagId] } });
    recipeId = (await recipe.json()).id;
    const collection = await page.request.post('/api/collections', { headers: SAME_ORIGIN, data: { name: 'Dim sum', color: 'orange', description: '' } });
    collectionId = (await collection.json()).id;
    const added = await page.request.post(`/api/collections/${collectionId}/recipes`, { headers: SAME_ORIGIN, data: { recipeIds: [recipeId] } });
    expect(added.ok()).toBe(true);
  });

  test('the full sidebar shows filters only on the recipe list', async () => {
    await page.goto('/');
    await expect(filters()).toBeVisible();
    await page.goto(filteredList());
    await expect(filters()).toBeVisible();
    await expect(page.getByRole('complementary').getByRole('button', { name: 'Clear all' })).toBeVisible();

    for (const path of ['/plan', `/recipes/${recipeId}`, `/recipes/${recipeId}/edit`, '/recipes/new', '/settings', '/trash']) {
      await page.goto(path);
      // The rest of the sidebar is there, so the filters are really left out, not just late.
      await expect(page.getByRole('complementary').getByRole('link', { name: /Dim sum/ })).toBeVisible();
      await expect(page.getByRole('main').getByRole('heading').first()).toBeVisible();
      await expect(filters(), path).toHaveCount(0);
    }
  });

  test('“All recipes” on a recipe goes back to the same list', async () => {
    await openFromFilteredList();
    await backLink().click();
    await expect(page).toHaveURL(filteredList());
    await expect(page.getByLabel('Search recipes')).toHaveValue('turnip');
    await expect(page.getByLabel('Sort recipes')).toHaveValue('title');
    await expect(page.getByRole('heading', { name: 'Dim sum', level: 1 })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Remove filter Breakfast' })).toBeVisible();
  });

  test('the way back survives a reload, and editing the recipe', async () => {
    await openFromFilteredList();
    await page.reload();
    await page.getByRole('link', { name: 'Edit', exact: true }).click();
    await page.getByRole('link', { name: 'Cancel' }).click();
    await expect(backLink()).toHaveAttribute('href', filteredList());

    await page.getByRole('link', { name: 'Edit', exact: true }).click();
    await page.getByLabel('Description (optional)').fill('Crispy outside.');
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByText('Crispy outside.')).toBeVisible();
    await backLink().click();
    await expect(page).toHaveURL(filteredList());
  });

  test('the way back survives moving the recipe to the Trash and undoing it', async () => {
    await openFromFilteredList();
    page.once('dialog', (d) => d.accept());
    await page.getByRole('button', { name: 'Move to Trash' }).click();
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(page.getByRole('heading', { name: 'Turnip Cake', level: 1 })).toBeVisible();
    await expect(backLink()).toHaveAttribute('href', filteredList());
  });

  test('a recipe opened directly or from the meal plan goes back to all recipes', async () => {
    // A shared link opens in its own tab.
    const shared = await page.context().newPage();
    await shared.goto(`/recipes/${recipeId}`);
    await shared.getByRole('main').getByRole('link', { name: 'All recipes' }).click();
    await expect(shared).toHaveURL('/');
    await shared.close();

    // Even right after using a filtered list.
    await page.request.post('/api/plan/entries', { headers: SAME_ORIGIN, data: { dates: ['2026-12-08'], rowId: 1, recipeId } });
    await openFromFilteredList();
    await page.goto('/plan?week=2026-12-07');
    // Forced: outside editing, the drag library marks a meal as disabled (it cannot be dragged), though its link works.
    await page
      .getByRole('main')
      .getByRole('link', { name: /Turnip Cake/ })
      .click({ force: true });
    await expect(page.getByRole('heading', { name: 'Turnip Cake', level: 1 })).toBeVisible();
    await backLink().click();
    await expect(page).toHaveURL('/');
  });
});
