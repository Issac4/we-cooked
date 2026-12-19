import { expect, test, type Page } from '@playwright/test';
import { newMember, PNG, SAME_ORIGIN } from './helpers';

/** Tuesday 17 Nov 2026 in the browser, so the plan's weeks are stable. */
const NOW = new Date('2026-11-17T10:00:00');

async function addRecipe(page: Page, title: string, extra: Record<string, unknown> = {}) {
  const res = await page.request.post('/api/recipes', { headers: SAME_ORIGIN, data: { title, steps: [{ section: 'cooking', text: 'Cook it.' }], ...extra } });
  expect(res.status()).toBe(201);
  return (await res.json()).id as number;
}

async function rowId(page: Page, name: string) {
  const view = await (await page.request.get('/api/plan?from=2026-11-16&to=2026-11-22')).json();
  return view.rows.find((r: { name: string }) => r.name === name).id as number;
}

/** Holds matching requests until release() is called. */
async function holdRequests(page: Page, url: string | RegExp, method = 'GET') {
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  await page.route(url, async (route) => {
    if (route.request().method() !== method) return route.fallback();
    await gate;
    await route.fallback();
  });
  return { release };
}

test.describe.serial('stability', () => {
  let page: Page;

  test.beforeAll(async ({ browser }) => {
    page = (await newMember(browser, `Steady${test.info().workerIndex}`, 'member-password-1', { viewport: { width: 1440, height: 1000 } })).page;
    await page.clock.setFixedTime(NOW);
  });

  test('a recipe address that is not a number says "not found"', async () => {
    await page.goto('/recipes/abc');
    await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
    await page.goto('/recipes/0/edit');
    await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
  });

  test('a page that breaks shows a way out instead of a blank screen', async () => {
    await addRecipe(page, 'Broken Soup');
    // A second tab where formatting dates fails once asked to, so the recipe page breaks while drawing.
    const tab = await page.context().newPage();
    await tab.addInitScript(() => {
      const Real = Intl.DateTimeFormat;
      const Broken = function (...args: ConstructorParameters<typeof Real>) {
        if ((window as { breakDates?: boolean }).breakDates) throw new Error('Dates are broken');
        return new Real(...args);
      };
      Broken.prototype = Real.prototype;
      (Intl as { DateTimeFormat: unknown }).DateTimeFormat = Broken;
    });
    await tab.goto('/');
    await expect(tab.getByRole('heading', { name: 'All recipes' })).toBeVisible();
    await tab.evaluate(() => ((window as { breakDates?: boolean }).breakDates = true));
    await tab
      .getByRole('link', { name: /Broken Soup/ })
      .first()
      .click();
    await expect(tab.getByRole('heading', { name: 'Something went wrong' })).toBeVisible();
    await tab.evaluate(() => ((window as { breakDates?: boolean }).breakDates = false));
    await tab.getByRole('link', { name: 'Back to all recipes' }).click();
    await expect(tab.getByRole('heading', { name: 'All recipes' })).toBeVisible();
    await tab.close();
  });

  test('a proxy error page (not JSON) gives a clear message', async () => {
    await page.route('**/api/recipes?*', (route) => route.fulfill({ status: 502, contentType: 'text/html', body: '<html><body>Bad gateway</body></html>' }));
    await page.goto('/');
    await expect(page.getByText('The server did not answer properly (502). Try again in a moment.')).toBeVisible();
    await page.unroute('**/api/recipes?*');
  });

  test('moving a recipe to the Trash and back keeps collection counts right', async () => {
    const id = await addRecipe(page, 'Counted Congee');
    const col = await (await page.request.post('/api/collections', { headers: SAME_ORIGIN, data: { name: 'Counted' } })).json();
    await page.request.post(`/api/collections/${col.id}/recipes`, { headers: SAME_ORIGIN, data: { recipeIds: [id] } });
    await page.goto(`/recipes/${id}`);
    const sidebar = page.getByRole('complementary');
    await expect(sidebar.getByRole('link', { name: /Counted\s*1/ })).toBeVisible();
    page.once('dialog', (d) => d.accept());
    await page.getByRole('button', { name: 'Move to Trash' }).click();
    await expect(sidebar.getByRole('link', { name: /Counted\s*0/ })).toBeVisible();
    await page.goto('/trash');
    await page.getByRole('button', { name: 'Restore' }).click();
    await expect(sidebar.getByRole('link', { name: /Counted\s*1/ })).toBeVisible();
  });

  test('a failed undo of moving a recipe to the Trash says so', async () => {
    const id = await addRecipe(page, 'Undo Udon');
    await page.goto(`/recipes/${id}`);
    page.once('dialog', (d) => d.accept());
    await page.getByRole('button', { name: 'Move to Trash' }).click();
    await page.route(`**/api/trash/${id}/restore`, (route) => route.fulfill({ status: 500, json: { error: 'Could not restore it right now' } }));
    await page.locator('[data-sonner-toast]', { hasText: 'Moved “Undo Udon” to the Trash' }).getByRole('button', { name: 'Undo' }).click();
    await expect(page.getByText('Could not restore it right now')).toBeVisible();
    await page.unroute(`**/api/trash/${id}/restore`);
  });

  test('pressing Undo twice brings a recipe back from the Trash once, without an error', async () => {
    const id = await addRecipe(page, 'Twice Tart');
    await page.goto(`/recipes/${id}`);
    page.once('dialog', (d) => d.accept());
    await page.getByRole('button', { name: 'Move to Trash' }).click();
    let restores = 0;
    page.on('request', (r) => r.url().endsWith(`/api/trash/${id}/restore`) && restores++);
    // The button stays focused while the notice slides away, so a quick second Enter reaches it too.
    await page.locator('[data-sonner-toast]', { hasText: 'Moved “Twice Tart” to the Trash' }).getByRole('button', { name: 'Undo' }).focus();
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { level: 1, name: 'Twice Tart' })).toBeVisible();
    await page.waitForTimeout(500);
    expect(restores).toBe(1);
    await expect(page.getByText('Could not bring it back')).toHaveCount(0);
  });

  test('a corrupted draft on this device is ignored instead of breaking the form', async () => {
    await page.goto('/');
    await page.evaluate(() => localStorage.setItem('wc-draft:new', JSON.stringify({ savedAt: 'yesterday', form: { title: 5, ingredients: 'none' } })));
    await page.goto('/recipes/new');
    await expect(page.getByRole('heading', { name: 'New recipe' })).toBeVisible();
    await expect(page.getByText('You have unsaved changes')).toHaveCount(0);
    await page.getByLabel('Name', { exact: true }).fill('Fresh start');
    await expect(page.getByLabel('Name', { exact: true })).toHaveValue('Fresh start');

    // Not JSON at all: dropped, not kept to fail again next time.
    await page.goto('/');
    await page.evaluate(() => localStorage.setItem('wc-draft:new', '{not json'));
    await page.goto('/recipes/new');
    await expect(page.getByRole('heading', { name: 'New recipe' })).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem('wc-draft:new'))).toBeNull();

    // A save time no date can hold.
    const form = { title: 'From the future', otherName: '', description: '', coverPhoto: null, servings: '', prepMins: '', cookMins: '', ingredients: [], steps: [], links: [], tagIds: [] };
    await page.goto('/');
    await page.evaluate((f) => localStorage.setItem('wc-draft:new', JSON.stringify({ savedAt: 1e20, baseUpdatedAt: null, form: f })), form);
    await page.goto('/recipes/new');
    await expect(page.getByRole('heading', { name: 'New recipe' })).toBeVisible();
    await expect(page.getByText('You have unsaved changes')).toHaveCount(0);
  });

  test('changes typed just before a save that finds the sign-in expired are kept as a draft', async ({ browser }) => {
    const other = (await newMember(browser, 'Drafty')).page;
    await other.goto('/recipes/new');
    await expect(other.getByRole('heading', { name: 'New recipe' })).toBeVisible();
    await other.context().clearCookies();
    // Save at once, before the draft would be written on its own.
    await other.getByLabel('Name', { exact: true }).fill('Last-second Laksa');
    await other.getByRole('button', { name: 'Save recipe' }).click();
    await expect(other.getByRole('link', { name: 'Sign in' }).first()).toBeVisible();
    const draft = await other.evaluate(() => localStorage.getItem('wc-draft:new'));
    expect(JSON.parse(draft ?? '{}').form?.title).toBe('Last-second Laksa');
    await other.context().close();
  });

  test('removing a photo while a new one is still uploading keeps it removed', async () => {
    const photo = await (await page.request.post('/api/uploads', { headers: SAME_ORIGIN, multipart: { file: { name: 'p.png', mimeType: 'image/png', buffer: PNG } } })).json();
    const id = await addRecipe(page, 'Photo Race Pie', { coverPhoto: photo.id });
    await page.goto(`/recipes/${id}/edit`);
    const upload = await holdRequests(page, '**/api/uploads', 'POST');
    await page.locator('input[type="file"]').setInputFiles({ name: 'new.png', mimeType: 'image/png', buffer: PNG });
    await expect(page.getByRole('button', { name: 'Uploading…' })).toBeVisible();
    await page.getByRole('button', { name: 'Remove photo' }).click();
    upload.release();
    await expect(page.getByRole('button', { name: 'Choose photo' })).toBeVisible();
    await page.waitForTimeout(500);
    await expect(page.getByAltText('Cover photo preview')).toHaveCount(0);
    await page.unroute('**/api/uploads');
  });

  test('a video title arriving after the link was changed is not used', async () => {
    await page.goto('/recipes/new');
    let answer!: () => void;
    const gate = new Promise<void>((r) => (answer = r));
    let asked = false;
    await page.route(/\/api\/link-preview/, async (route) => {
      asked = true;
      await gate;
      await route.fulfill({ json: { title: 'The old video' } });
    });
    await page.getByRole('button', { name: 'Add link' }).click();
    const link = page.getByLabel('Link', { exact: true });
    await link.fill('https://www.youtube.com/watch?v=aaaaaaaaaaa');
    await link.blur();
    await expect.poll(() => asked).toBe(true);
    await link.fill('https://example.com/a-different-recipe');
    answer();
    await page.waitForTimeout(500);
    await expect(page.getByLabel('Link title')).toHaveValue('');
    await page.unroute(/\/api\/link-preview/);
  });

  test('leaving a video link that already has a title does not count as a change', async () => {
    const id = await addRecipe(page, 'Titled Tacos', { links: [{ url: 'https://www.youtube.com/watch?v=bbbbbbbbbbb', title: 'Our own title' }] });
    await page.route(/\/api\/link-preview/, (route) => route.fulfill({ json: { title: 'Their title' } }));
    await page.goto(`/recipes/${id}/edit`);
    await page.getByLabel('Link', { exact: true }).focus();
    await page.getByLabel('Link', { exact: true }).blur();
    await page.waitForTimeout(500);
    let asked = false;
    page.once('dialog', (d) => ((asked = true), d.accept()));
    await page.getByRole('complementary').getByRole('link', { name: 'Trash' }).click();
    await expect(page).toHaveURL(/\/trash$/);
    expect(asked).toBe(false);
    await page.unroute(/\/api\/link-preview/);
  });

  test('dragging the mouse from inside a dialog onto the backdrop does not close it', async () => {
    await page.goto('/');
    await page.getByRole('complementary').getByRole('button', { name: 'New collection' }).click();
    const dialog = page.getByRole('dialog', { name: 'New collection' });
    const name = dialog.getByLabel('Name');
    await name.fill('Selecting text');
    const box = (await name.boundingBox())!;
    await page.mouse.move(box.x + box.width - 5, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(5, 5, { steps: 5 });
    await page.mouse.up();
    await expect(dialog).toBeVisible();
    // A plain click on the backdrop still closes it.
    await page.mouse.click(5, 5);
    await expect(dialog).toHaveCount(0);
  });

  test('a failed change to a collection from the recipe page is shown and put back', async () => {
    const id = await addRecipe(page, 'Toggle Tofu');
    await page.request.post('/api/collections', { headers: SAME_ORIGIN, data: { name: 'Toggles' } });
    await page.goto(`/recipes/${id}`);
    await page.route('**/api/collections/*/recipes', (route) => route.fulfill({ status: 500, json: { error: 'Saving collections is broken' } }));
    await page.getByRole('button', { name: 'Collection', exact: true }).click();
    const box = page.getByRole('checkbox', { name: 'Toggles' });
    await box.click();
    await expect(page.getByText('Saving collections is broken')).toBeVisible();
    await expect(box).not.toBeChecked();
    await page.unroute('**/api/collections/*/recipes');
  });

  test('a failed collection tick is shown and put back even when another tick came after it', async () => {
    const id = await addRecipe(page, 'Overlap Omelette');
    const first = await (await page.request.post('/api/collections', { headers: SAME_ORIGIN, data: { name: 'Overlap one' } })).json();
    await page.request.post('/api/collections', { headers: SAME_ORIGIN, data: { name: 'Overlap two' } });
    await page.goto(`/recipes/${id}`);
    // The first tick's save is held, then fails; the second goes through meanwhile.
    let fail!: () => void;
    const gate = new Promise<void>((r) => (fail = r));
    await page.route(`**/api/collections/${first.id}/recipes`, async (route) => {
      await gate;
      await route.fulfill({ status: 500, json: { error: 'Overlap one is broken' } });
    });
    await page.getByRole('button', { name: 'Collection', exact: true }).click();
    await page.getByRole('checkbox', { name: 'Overlap one' }).click();
    await page.getByRole('checkbox', { name: 'Overlap two' }).click();
    await expect(page.getByRole('checkbox', { name: 'Overlap two' })).toBeChecked();
    fail();
    await expect(page.getByText('Overlap one is broken')).toBeVisible();
    await expect(page.getByRole('checkbox', { name: 'Overlap one' })).not.toBeChecked();
    await expect(page.getByRole('checkbox', { name: 'Overlap two' })).toBeChecked();
    await page.unroute(`**/api/collections/${first.id}/recipes`);
  });

  test('the AI rules box waits for the saved rules before taking typing', async () => {
    const settings = await holdRequests(page, '**/api/settings');
    await page.goto('/settings');
    await expect(page.getByLabel('Rules for AI agents')).toBeDisabled();
    settings.release();
    await expect(page.getByLabel('Rules for AI agents')).toBeEnabled();
    await page.unroute('**/api/settings');
  });

  test('unsaved AI rules survive another setting being saved', async () => {
    await page.request.patch('/api/settings', { headers: SAME_ORIGIN, data: { holidayCalendars: ['HK'], hiddenHolidays: [] } });
    await page.goto('/settings');
    const rules = page.getByLabel('Rules for AI agents');
    await rules.fill('Use metric units. (not saved yet)');
    // Another card on the same page saves a setting.
    await page.getByRole('button', { name: 'Hide' }).first().click();
    await expect(page.getByText(/^Hidden: /)).toBeVisible();
    await expect(rules).toHaveValue('Use metric units. (not saved yet)');
  });

  test('hiding two holidays quickly never loses the first one', async () => {
    await page.request.patch('/api/settings', { headers: SAME_ORIGIN, data: { holidayCalendars: ['HK'], hiddenHolidays: [] } });
    await page.goto('/settings');
    const upcoming = await (await page.request.get('/api/settings/holidays?from=2026-11-17&to=2027-03-17')).json();
    const first = upcoming[0].date as string;
    const saving = await holdRequests(page, '**/api/settings', 'PATCH');
    await page.getByRole('button', { name: 'Hide' }).nth(0).click();
    // The second click comes while the first is still saving.
    await page.getByRole('button', { name: 'Hide' }).nth(1).click({ force: true });
    saving.release();
    await page.waitForTimeout(800);
    const settings = await (await page.request.get('/api/settings')).json();
    expect(settings.hiddenHolidays).toContain(first);
    await page.unroute('**/api/settings');
  });

  test('an expired sign-in shows the signed-out view at the next failed save', async ({ browser }) => {
    const other = (await newMember(browser, 'Expiring')).page;
    await other.goto('/settings');
    await expect(other.getByRole('heading', { name: 'Household settings' })).toBeVisible();
    await other.waitForLoadState('networkidle');
    await other.context().clearCookies();
    // Open a members-only page in the app: its first request is refused.
    await other.getByRole('complementary').getByRole('link', { name: 'Trash' }).click();
    await expect(other.getByRole('complementary').getByRole('link', { name: 'Sign in' })).toBeVisible();
    await other.context().close();
  });

  test.describe('meal plan', () => {
    test('events from the week being left do not spill into the next one while it loads', async () => {
      await page.request.post('/api/plan/events', { headers: SAME_ORIGIN, data: { name: 'Spill trip', from: '2026-11-18', to: '2026-11-19', away: false } });
      await page.goto('/plan');
      await expect(page.getByRole('button', { name: /Spill trip/ })).toBeVisible();
      const next = await holdRequests(page, /\/api\/plan\?from=2026-11-23/);
      await page.getByRole('button', { name: 'Next week' }).click();
      await expect(page.getByText('23 – 29 Nov 2026')).toBeVisible();
      await expect(page.getByRole('button', { name: /Spill trip/ })).toHaveCount(0);
      next.release();
      await page.unroute(/\/api\/plan\?from=2026-11-23/);
    });

    test('on a phone too, events from the week being left do not spill into the next one', async () => {
      await page.setViewportSize({ width: 390, height: 900 });
      await page.goto('/plan');
      await expect(page.getByRole('button', { name: /Spill trip/ })).toBeVisible();
      const next = await holdRequests(page, /\/api\/plan\?from=2026-11-23/);
      await page.getByRole('button', { name: 'Next week' }).click();
      await expect(page.getByText('23 – 29 Nov 2026')).toBeVisible();
      await expect(page.getByRole('button', { name: /Spill trip/ })).toHaveCount(0);
      next.release();
      await page.unroute(/\/api\/plan\?from=2026-11-23/);
      await page.setViewportSize({ width: 1440, height: 1000 });
    });

    test('a failed delete of an event is not shown again when the next event is opened', async () => {
      await page.goto('/plan');
      await page.route('**/api/plan/events/*', (route) => (route.request().method() === 'DELETE' ? route.fulfill({ status: 500, json: { error: 'Deleting events is broken' } }) : route.fallback()));
      await page.getByRole('button', { name: /Spill trip/ }).click();
      const dialog = page.getByRole('dialog', { name: 'Edit event' });
      await dialog.getByRole('button', { name: 'Delete event' }).click();
      await expect(dialog.getByText('Deleting events is broken')).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);
      await page.getByRole('button', { name: 'Add event' }).click();
      await expect(page.getByRole('dialog', { name: 'Add event' })).toBeVisible();
      await expect(page.getByText('Deleting events is broken')).toHaveCount(0);
      await page.keyboard.press('Escape');
      await page.unroute('**/api/plan/events/*');
    });

    test('pressing Undo twice restores a removed meal once', async () => {
      const lunch = await rowId(page, 'Lunch');
      await page.request.post('/api/plan/entries', { headers: SAME_ORIGIN, data: { dates: ['2026-11-16'], rowId: lunch, recipeId: null, placeId: null, text: 'Double Dumplings' } });
      await page.goto('/plan');
      await page.getByRole('button', { name: 'Edit week' }).click();
      await page.getByRole('button', { name: 'Options for Double Dumplings' }).click();
      await page.getByRole('menuitem', { name: 'Remove' }).click();
      await expect(page.getByRole('group', { name: 'Double Dumplings' })).toHaveCount(0);
      // The button stays focused while the notice slides away, so a quick second Enter reaches it too.
      await page.locator('[data-sonner-toast]', { hasText: 'Removed “Double Dumplings”' }).getByRole('button', { name: 'Undo' }).focus();
      await page.keyboard.press('Enter');
      await page.keyboard.press('Enter');
      await expect(page.getByRole('group', { name: 'Double Dumplings' })).toHaveCount(1);
      await page.waitForTimeout(500);
      const view = await (await page.request.get('/api/plan?from=2026-11-16&to=2026-11-22')).json();
      expect(view.entries.filter((e: { label: string }) => e.label === 'Double Dumplings')).toHaveLength(1);
    });

    test('Alt held while switching windows does not turn the next drag into a copy', async () => {
      await page.goto('/plan');
      await page.getByRole('button', { name: 'Edit week' }).click();
      // Alt goes down here, the window loses focus, and the key comes up in another app.
      await page.evaluate(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Alt', altKey: true }));
        window.dispatchEvent(new Event('blur'));
      });
      const from = (await page.getByRole('group', { name: 'Double Dumplings' }).first().boundingBox())!;
      const to = (await page.getByRole('button', { name: 'Add to Dinner on Wednesday 18 Nov' }).boundingBox())!;
      await page.mouse.move(from.x + 20, from.y + from.height / 2);
      await page.mouse.down();
      await page.mouse.move(from.x + 30, from.y + from.height / 2, { steps: 4 });
      await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 12 });
      await page.mouse.up();
      await expect(page.locator('[data-sonner-toast]', { hasText: 'Moved “Double Dumplings”' })).toBeVisible();
      await expect(page.getByRole('group', { name: 'Double Dumplings' })).toHaveCount(1);
    });

    test('leaving the plan in the middle of a drag leaves the rest of the app clickable', async () => {
      await page.goto('/');
      await page.getByRole('complementary').getByRole('link', { name: 'Meal plan' }).click();
      await page.getByRole('button', { name: 'Edit week' }).click();
      const from = (await page.getByRole('group', { name: 'Double Dumplings' }).first().boundingBox())!;
      await page.mouse.move(from.x + 20, from.y + from.height / 2);
      await page.mouse.down();
      await page.mouse.move(from.x + 60, from.y + 40, { steps: 6 });
      await page.evaluate(() => history.back());
      await expect(page.getByRole('heading', { name: 'All recipes' })).toBeVisible();
      await page.mouse.up();
      await page.waitForTimeout(300);
      await page.getByRole('complementary').getByRole('link', { name: 'Household settings' }).click();
      await expect(page).toHaveURL(/\/settings$/);
    });
  });
});
