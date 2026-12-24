import { expect, test, type Locator, type Page } from '@playwright/test';
import { holdRequests, newMember, shot, SAME_ORIGIN } from './helpers';

/** Tuesday 17 Nov 2026 in the browser, so weeks and "today" are stable. */
const NOW = new Date('2026-11-17T10:00:00');

function cellAdd(page: Page, row: string, day: string) {
  return page.getByRole('button', { name: `Add to ${row} on ${day}` });
}
function entry(page: Page, label: string) {
  return page.getByRole('group', { name: label });
}
/** The name of the whole-day events row on the week grid. */
function eventsRow(page: Page) {
  return page.getByText('Events', { exact: true });
}

/** Drag with real mouse moves (dnd-kit needs a few pixels of movement to start). */
async function drag(page: Page, from: Locator, to: Locator, alt = false) {
  const a = (await from.boundingBox())!;
  const b = (await to.boundingBox())!;
  if (alt) await page.keyboard.down('Alt');
  await page.mouse.move(a.x + 20, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(a.x + 30, a.y + a.height / 2, { steps: 4 });
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 12 });
  await page.mouse.up();
  if (alt) await page.keyboard.up('Alt');
}

test.describe.serial('meal plan', () => {
  let page: Page;
  let recipeId = 0;

  test('add a recipe to three days at once, and plain text', async ({ browser }) => {
    page = (await newMember(browser, 'Chef', 'member-password-1', { viewport: { width: 1440, height: 1000 } })).page;
    await page.clock.setFixedTime(NOW);
    const res = await page.request.post('/api/recipes', { headers: SAME_ORIGIN, data: { title: 'Braised Pork Belly', steps: [{ section: 'cooking', text: 'Simmer.' }] } });
    recipeId = (await res.json()).id;

    await page.goto('/plan');
    await expect(page.getByText('16 – 22 Nov 2026')).toBeVisible();
    await expect(page.getByText('Today', { exact: true })).toBeVisible();

    await cellAdd(page, 'Dinner', 'Monday 16 Nov').click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Type a dish, or search your recipes').fill('pork');
    await dialog.getByRole('button', { name: /^Wed\s*18/ }).click();
    await dialog.getByRole('button', { name: /^Fri\s*20/ }).click();
    await expect(dialog.getByRole('heading', { name: /\+ 2 more/ })).toBeVisible();
    await shot(page, 'plan-add-dialog');
    await dialog.getByRole('button', { name: /Braised Pork Belly/ }).click();
    await expect(entry(page, 'Braised Pork Belly')).toHaveCount(3);

    await cellAdd(page, 'Lunch', 'Tuesday 17 Nov').click();
    await page.getByLabel('Type a dish, or search your recipes').fill('Leftovers');
    await page.getByLabel('Type a dish, or search your recipes').press('Enter');
    await expect(entry(page, 'Leftovers')).toHaveCount(1);

    // Recently planned items show when the box is empty.
    await cellAdd(page, 'Lunch', 'Wednesday 18 Nov').click();
    await expect(page.getByRole('dialog').getByRole('button', { name: /Leftovers/ })).toBeVisible();
    await page.keyboard.press('Escape');
  });

  test('add a row and move it between Lunch and Dinner', async () => {
    await page.getByRole('button', { name: 'Add row' }).click();
    await page.getByLabel('Row name').fill('Kids’ snack');
    await page.getByRole('button', { name: 'Add', exact: true }).click();
    await page.getByRole('button', { name: 'Options for row Kids’ snack' }).click();
    await page.getByRole('menuitem', { name: 'Move up' }).click();
    const labels = page.locator('[aria-label^="Options for row "]');
    await expect(labels).toHaveCount(4);
    await expect
      .poll(async () => await labels.evaluateAll((els) => els.map((e) => e.getAttribute('aria-label'))))
      .toEqual(['Options for row Breakfast', 'Options for row Lunch', 'Options for row Kids’ snack', 'Options for row Dinner']);
  });

  test('an away weekend greys out those days', async () => {
    await page.getByRole('button', { name: 'Add event' }).click();
    const dialog = page.getByRole('dialog', { name: 'Add event' });
    await dialog.getByLabel('What is happening').fill('Weekend trip');
    await dialog.getByLabel('From').fill('2026-11-21');
    await dialog.getByLabel('To').fill('2026-11-22');
    await dialog.getByRole('button', { name: 'Add event' }).click();
    await expect(page.getByRole('button', { name: /Weekend trip · away, no meals at home/ })).toBeVisible();
    await expect(page.getByText('Away', { exact: true })).toHaveCount(8); // 2 days × 4 rows
    await expect(cellAdd(page, 'Dinner', 'Saturday 21 Nov')).toHaveCount(0);
    await shot(page, 'plan-week');
  });

  test('drag moves an entry; Alt-drag copies it', async () => {
    const dest = page.getByRole('button', { name: 'Add to Lunch on Thursday 19 Nov' });
    await drag(page, entry(page, 'Leftovers'), dest);
    await expect(page.getByRole('button', { name: 'Add to Lunch on Tuesday 17 Nov' })).toBeVisible();
    await expect(entry(page, 'Leftovers')).toHaveCount(1);
    await drag(page, entry(page, 'Leftovers'), page.getByRole('button', { name: 'Add to Lunch on Friday 20 Nov' }), true);
    await expect(entry(page, 'Leftovers')).toHaveCount(2);
  });

  test('a planned week opens to read; Edit week shows the add buttons and menus, events stay editable', async () => {
    await page.goto('/plan');
    await expect(entry(page, 'Leftovers')).toHaveCount(2);
    await expect(page.getByRole('button', { name: /^Add to / })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Options for Leftovers' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Add row' })).toHaveCount(0);
    await expect(page.locator('[aria-label^="Options for row "]')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Add event' })).toBeVisible();
    await expect(page.getByRole('button', { name: /Weekend trip/ })).toBeVisible();
    await expect(entry(page, 'Braised Pork Belly').first().getByRole('link')).toHaveAttribute('href', `/recipes/${recipeId}`);
    await shot(page, 'plan-view-mode');

    await page.getByRole('button', { name: 'Edit week' }).click();
    await expect(cellAdd(page, 'Lunch', 'Tuesday 17 Nov')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Add row' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Options for Leftovers' })).toHaveCount(2);
    await page.getByRole('button', { name: 'Done' }).click();
    await expect(cellAdd(page, 'Lunch', 'Tuesday 17 Nov')).toHaveCount(0);
    await page.getByRole('button', { name: 'Edit week' }).click();
  });

  test('edit a meal, and undo edits, removals and moves from the notice', async () => {
    const undo = (text: string) => page.locator('[data-sonner-toast]', { hasText: text }).getByRole('button', { name: 'Undo' });
    // Edit: the same box, filled in; pick a recipe instead of the text.
    await page.getByRole('button', { name: 'Options for Leftovers' }).first().click();
    await page.getByRole('menuitem', { name: 'Edit…' }).click();
    const dialog = page.getByRole('dialog', { name: /Edit meal · Thu 19 Nov · Lunch/ });
    const dish = dialog.getByLabel('Type a dish, or search your recipes');
    await expect(dish).toHaveValue('Leftovers');
    await expect(dialog.getByText('Also add to')).toHaveCount(0);
    await dish.fill('pork');
    await shot(page, 'plan-edit-meal');
    await dialog.getByRole('button', { name: /Braised Pork Belly/ }).click();
    await expect(entry(page, 'Braised Pork Belly')).toHaveCount(4);
    await expect(entry(page, 'Leftovers')).toHaveCount(1);
    await shot(page, 'plan-undo-notice');
    await undo('Changed “Leftovers” to “Braised Pork Belly”').click();
    await expect(entry(page, 'Leftovers')).toHaveCount(2);
    await expect(entry(page, 'Braised Pork Belly')).toHaveCount(3);

    // Remove, then undo: it comes back to the same cell.
    await page.getByRole('button', { name: 'Options for Braised Pork Belly' }).nth(1).click();
    // The bottom row's menu isn't cut off by the week grid.
    await expect(page.getByRole('menuitem', { name: 'Remove' })).toBeInViewport({ ratio: 1 });
    await page.getByRole('menuitem', { name: 'Remove' }).click();
    await expect(entry(page, 'Braised Pork Belly')).toHaveCount(2);
    await undo('Removed “Braised Pork Belly”').click();
    await expect(entry(page, 'Braised Pork Belly')).toHaveCount(3);
    await expect(cellAdd(page, 'Dinner', 'Wednesday 18 Nov').locator('..').getByRole('group', { name: 'Braised Pork Belly' })).toBeVisible();

    // Drag, then undo: back where it was.
    await drag(page, entry(page, 'Leftovers').first(), cellAdd(page, 'Breakfast', 'Monday 16 Nov'));
    await expect(cellAdd(page, 'Breakfast', 'Monday 16 Nov').locator('..').getByRole('group', { name: 'Leftovers' })).toBeVisible();
    await undo('Moved “Leftovers” to Mon 16 Nov · Breakfast').click();
    await expect(cellAdd(page, 'Breakfast', 'Monday 16 Nov').locator('..').getByRole('group', { name: 'Leftovers' })).toHaveCount(0);
    await expect(cellAdd(page, 'Lunch', 'Thursday 19 Nov').locator('..').getByRole('group', { name: 'Leftovers' })).toBeVisible();

    // Dragging a recipe moves it; letting go doesn't open the recipe.
    await drag(page, entry(page, 'Braised Pork Belly').first(), cellAdd(page, 'Breakfast', 'Monday 16 Nov'));
    await expect(cellAdd(page, 'Breakfast', 'Monday 16 Nov').locator('..').getByRole('group', { name: 'Braised Pork Belly' })).toBeVisible();
    await expect(page).toHaveURL(/\/plan/);
    await undo('Moved “Braised Pork Belly” to Mon 16 Nov · Breakfast').click();
    await expect(cellAdd(page, 'Dinner', 'Monday 16 Nov').locator('..').getByRole('group', { name: 'Braised Pork Belly' })).toBeVisible();
    // A plain click still opens it.
    await entry(page, 'Braised Pork Belly').first().getByRole('link').click();
    await expect(page).toHaveURL(new RegExp(`/recipes/${recipeId}$`));
    // The address changes before the recipe page is drawn (the router renders it as a transition).
    // Going back before then keeps the plan on screen, still in edit mode, so wait for the recipe.
    await expect(page.getByRole('heading', { level: 1, name: 'Braised Pork Belly' })).toBeVisible();
    await page.goBack();
    // Back on the plan, it opens to read again.
    await page.getByRole('button', { name: 'Edit week' }).click();
  });

  test('repeat an entry into next week, then copy a whole week', async () => {
    await page.getByRole('button', { name: 'Options for Leftovers' }).first().click();
    await page.getByRole('menuitem', { name: 'Repeat on other days…' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: 'Thursday 26 Nov' }).click();
    await dialog.getByRole('button', { name: 'Add to 1 day' }).click();
    await page.getByRole('button', { name: 'Next week' }).click();
    await expect(page.getByText('23 – 29 Nov 2026')).toBeVisible();
    await expect(entry(page, 'Leftovers')).toHaveCount(1);

    await page.getByRole('button', { name: 'Next week' }).click();
    await expect(page.getByText('30 Nov – 6 Dec 2026')).toBeVisible();
    await page.getByRole('button', { name: 'Copy last week' }).click();
    await expect(entry(page, 'Leftovers')).toHaveCount(1);
    await expect(page.getByText(/Copied 1 meals from last week/)).toBeVisible();
  });

  test('holidays turn red; week can start on Sunday', async () => {
    await page.goto('/settings');
    await page.getByLabel('Country').selectOption({ label: 'Canada' });
    await page.getByLabel('Province / state (optional)').selectOption({ label: 'Ontario' });
    await page.getByRole('button', { name: 'Add calendar' }).click();
    await expect(page.getByText('Canada · Ontario').first()).toBeVisible();
    await expect(page.getByText(/Christmas Day/).first()).toBeVisible();
    await page.getByRole('group', { name: 'Week starts on' }).getByRole('button', { name: 'sunday' }).click();
    await shot(page, 'settings-plan');

    await page.goto('/plan?week=2026-12-21');
    await expect(page.getByText('20 – 26 Dec 2026')).toBeVisible();
    await expect(page.getByText('Christmas Day')).toBeVisible();
    await expect(page.getByText('Boxing Day')).toBeVisible();
    await shot(page, 'plan-christmas');
    await page.goto('/settings');
    await page.getByRole('group', { name: 'Week starts on' }).getByRole('button', { name: 'monday' }).click();
    await expect(page.getByRole('group', { name: 'Week starts on' }).getByRole('button', { name: 'monday' })).toHaveAttribute('aria-pressed', 'true');
  });

  test('add to plan from a recipe; its cooking history shows the days', async () => {
    await page.goto(`/recipes/${recipeId}`);
    await expect(page.getByText(/On the plan 1 time in the past year · last Mon 16 Nov · next Wed 18 Nov/)).toBeVisible();
    await page.getByRole('button', { name: 'Add to plan' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: 'Next week' }).click();
    await dialog.getByRole('button', { name: /^Tuesday 24 Nov/ }).click();
    await dialog.getByRole('button', { name: 'Lunch', exact: true }).click();
    await dialog.getByRole('button', { name: 'Add to 1 day' }).click();
    await expect(page.getByText('Added to Lunch on Tue 24.')).toBeVisible();
    await shot(page, 'recipe-history');
  });

  test('eating out: places are remembered, renamed everywhere and merged', async () => {
    await page.goto('/plan?week=2026-12-14');
    const dialog = page.getByRole('dialog');
    const dish = dialog.getByLabel('Type a dish, or search your recipes');
    await cellAdd(page, 'Lunch', 'Monday 14 Dec').click();
    await dish.fill('飲茶');
    await dialog.getByLabel('Eating out or takeaway').check();
    await expect(dialog.getByRole('button', { name: /Add “飲茶” as a new place/ })).toBeVisible();
    await dish.press('Enter');
    await expect(entry(page, '飲茶').getByLabel('Eating out')).toBeVisible();

    // Typed again, the place on the list comes first: no box to tick, no duplicate.
    await cellAdd(page, 'Lunch', 'Wednesday 16 Dec').click();
    await dish.fill('飲 茶');
    await expect(dialog.getByRole('button', { name: /^飲茶\s*Eating out/ })).toBeVisible();
    await dish.press('Enter');
    await expect(entry(page, '飲茶').getByLabel('Eating out')).toHaveCount(2);

    // Someone typed "PizzaHut" as plain text; mark it from its menu.
    await cellAdd(page, 'Dinner', 'Tuesday 15 Dec').click();
    await dish.fill('PizzaHut');
    await dish.press('Enter');
    await expect(entry(page, 'PizzaHut').getByLabel('Eating out')).toHaveCount(0);
    await page.getByRole('button', { name: 'Options for PizzaHut' }).click();
    await page.getByRole('menuitem', { name: 'Mark as eating out' }).click();
    await expect(entry(page, 'PizzaHut').getByLabel('Eating out')).toBeVisible();

    // Rename it with a map link from the plan: the chip follows.
    await page.getByRole('button', { name: 'Options for PizzaHut' }).click();
    await page.getByRole('menuitem', { name: 'Edit place…' }).click();
    await expect(dialog.getByLabel('Name', { exact: true })).toHaveValue('PizzaHut');
    await dialog.getByLabel('Name', { exact: true }).fill('Pizza Hut');
    await dialog.getByLabel('Google Maps link (optional)').fill('https://maps.app.goo.gl/example');
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(entry(page, 'Pizza Hut').getByRole('link', { name: /Pizza Hut/ })).toHaveAttribute('href', 'https://maps.app.goo.gl/example');
    await shot(page, 'plan-eating-out');

    // A duplicate under another name, merged from Household settings.
    await cellAdd(page, 'Dinner', 'Thursday 17 Dec').click();
    await dish.fill('必勝客');
    await dialog.getByLabel('Eating out or takeaway').check();
    await dish.press('Enter');
    await page.goto('/settings');
    await expect(page.getByText(/Restaurants and takeaways on the meal plan · 3 places/)).toBeVisible();
    await page.getByRole('link', { name: 'Manage places' }).click();
    await expect(page.getByRole('heading', { name: 'Places we eat out' })).toBeVisible();
    const card = page.getByRole('list', { name: 'Places' });
    // Search narrows the list; sort by most visited puts 飲茶 (twice) first.
    await page.getByLabel('Search places').fill('茶');
    await expect(card.getByRole('listitem')).toHaveCount(1);
    await page.getByLabel('Search places').fill('');
    await page.getByRole('button', { name: 'Most visited' }).click();
    await expect(card.getByRole('listitem').first()).toContainText('飲茶');
    await expect(card.getByText('必勝客')).toBeVisible();
    await card.getByRole('button', { name: 'Edit 必勝客' }).click();
    await expect(dialog.getByLabel('Name', { exact: true })).toHaveValue('必勝客');
    await dialog.getByLabel('Name', { exact: true }).fill('pizza hut');
    await expect(dialog.getByText('“Pizza Hut” is already on the list.')).toBeVisible();
    await shot(page, 'places-merge');
    await dialog.getByRole('button', { name: 'Merge into “Pizza Hut”' }).click();
    await expect(page.getByRole('list', { name: 'Places' }).getByText('必勝客')).toHaveCount(0);
    await expect(card.getByText('2 times · last 17 Dec 2026')).toBeVisible();
    await shot(page, 'places-card');

    await page.goto('/plan?week=2026-12-14');
    await expect(entry(page, 'Pizza Hut')).toHaveCount(2);
    await page.getByRole('button', { name: 'Edit week' }).click();

    // Back to cooking at home.
    await page.getByRole('button', { name: 'Options for Pizza Hut' }).first().click();
    await page.getByRole('menuitem', { name: 'Mark as cooked at home' }).click();
    await expect(entry(page, 'Pizza Hut').getByLabel('Eating out')).toHaveCount(1);
  });

  test('between-meals events: add with a time and colour, then drag to another gap', async () => {
    const rows: { id: number; name: string }[] = (await (await page.request.get('/api/plan?from=2027-01-03&to=2027-01-09')).json()).rows;
    const rowId = (name: string) => rows.find((r) => r.name === name)!.id;
    await page.goto('/plan?week=2027-01-05');
    await page.getByRole('button', { name: 'Add event' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: 'Between meals' }).click();
    await dialog.getByLabel('What is happening').fill('Massage - Beth');
    await dialog.getByLabel('Day').fill('2027-01-06');
    await dialog.getByLabel('Time (optional)').fill('14:15');
    await dialog.getByLabel('How long (optional)').selectOption({ label: '1 h' });
    await dialog.getByLabel('Show it').selectOption({ label: 'After Lunch' });
    await dialog.getByRole('radio', { name: 'Pink' }).click();
    await shot(page, 'event-between-dialog');
    await dialog.getByRole('button', { name: 'Add event' }).click();

    const chip = page.getByRole('button', { name: '14:15–15:15 Massage - Beth, drag to move' });
    await expect(page.getByTestId(`gap-2027-01-06-${rowId('Lunch')}`).getByRole('button', { name: /Massage - Beth/ })).toBeVisible();
    // Not a banner above the week.
    await expect(eventsRow(page)).toHaveCount(0);
    await shot(page, 'event-between-grid');

    // Drag it to Thursday, after Dinner. The drop lines only appear once dragging starts.
    const a = (await chip.boundingBox())!;
    await page.mouse.move(a.x + 20, a.y + a.height / 2);
    await page.mouse.down();
    await page.mouse.move(a.x + 30, a.y + a.height / 2, { steps: 4 });
    const target = page.getByTestId(`gap-2027-01-07-${rowId('Dinner')}`);
    await expect(target).toBeVisible();
    const b = (await target.boundingBox())!;
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 12 });
    await page.mouse.up();
    await expect(page.getByTestId(`gap-2027-01-07-${rowId('Dinner')}`).getByRole('button', { name: /Massage - Beth/ })).toBeVisible();
    const ev = (await (await page.request.get('/api/plan?from=2027-01-03&to=2027-01-09')).json()).events.find((e: any) => e.name === 'Massage - Beth');
    expect(ev).toMatchObject({ from: '2027-01-07', to: '2027-01-07', afterRowId: rowId('Dinner'), time: '14:15', durationMin: 60, color: 'pink', kind: 'between' });

    // Click opens it; switching to "Whole day(s)" makes it a banner again.
    await chip.click();
    await dialog.getByRole('button', { name: 'Whole day(s)' }).click();
    await dialog.getByLabel('We are away, no meals at home').uncheck();
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByRole('button', { name: /^Massage - Beth$/ })).toBeVisible();
    await expect(eventsRow(page)).toBeVisible();
  });

  test('event colours can be named; the week shows a key and the picker shows the names', async () => {
    await page.goto('/plan?week=2027-01-05');
    // Nothing named yet: no key.
    await expect(page.getByRole('list', { name: 'Event colours' })).toHaveCount(0);

    await page.goto('/settings');
    await page.getByLabel('Pink means').fill('Treats');
    await page.getByLabel('Red means').fill('Important');
    await shot(page, 'settings-event-colours');
    await page.getByRole('button', { name: 'Save colour names' }).click();
    await expect(page.getByText('Colour names saved')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Save colour names' })).toBeDisabled();

    // The pink massage is this week; red is not used, so only pink is in the key.
    await page.goto('/plan?week=2027-01-05');
    const key = page.getByRole('list', { name: 'Event colours' });
    await expect(key).toHaveText('Pink: Treats');
    await shot(page, 'plan-colour-key');

    // Opening the event shows its colour's meaning; named colours come first.
    await page.getByRole('button', { name: /^Massage - Beth$/ }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('radio', { name: 'Pink · Treats' })).toHaveAttribute('aria-checked', 'true');
    await expect(dialog.getByRole('radio').first()).toHaveAccessibleName('Red · Important');
    await shot(page, 'event-dialog-named-colours');
    await dialog.getByRole('radio', { name: 'Red · Important' }).click();
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(key).toHaveText('Red: Important');
  });

  test('a box opens fresh: a cancelled change is not shown next time', async () => {
    await page.goto('/plan?week=2027-01-05');
    const dialog = page.getByRole('dialog');
    const massage = page.getByRole('button', { name: /^Massage - Beth$/ });
    await massage.click();
    await dialog.getByLabel('What is happening').fill('Changed my mind');
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(massage).toBeFocused(); // keyboard users carry on from where they were
    await massage.click();
    await expect(dialog.getByLabel('What is happening')).toHaveValue('Massage - Beth');
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    // A new event starts empty, not with the last one's details.
    await page.getByRole('button', { name: 'Add event' }).click();
    await expect(dialog.getByLabel('What is happening')).toHaveValue('');
    await dialog.getByRole('button', { name: 'Cancel' }).click();

    // Same for a meal: text typed into one cell's box is gone when another cell's box opens.
    const editWeek = page.getByRole('button', { name: 'Edit week' });
    if (await editWeek.isVisible()) await editWeek.click();
    await cellAdd(page, 'Lunch', 'Wednesday 6 Jan').click();
    await dialog.getByLabel('Type a dish, or search your recipes').fill('Not this one');
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await cellAdd(page, 'Dinner', 'Thursday 7 Jan').click();
    await expect(dialog.getByLabel('Type a dish, or search your recipes')).toHaveValue('');
    await page.keyboard.press('Escape');
  });

  test('closing a box while it saves: the change still lands and the next box stays open', async () => {
    const view = await (await page.request.get('/api/plan?from=2027-01-04&to=2027-01-10')).json();
    const lunch = view.rows.find((r: { name: string }) => r.name === 'Lunch').id as number;
    const made = await page.request.post('/api/plan/entries', { headers: SAME_ORIGIN, data: { dates: ['2027-01-08'], rowId: lunch, text: 'Congee' } });
    expect(made.status()).toBe(201);
    await page.goto('/plan?week=2027-01-05');
    await expect(entry(page, 'Congee')).toBeVisible();
    await page.getByRole('button', { name: 'Edit week' }).click();

    const saving = await holdRequests(page, /\/api\/plan\/entries\/\d+$/, 'PUT');
    await page.getByRole('button', { name: 'Options for Congee' }).click();
    await page.getByRole('menuitem', { name: 'Edit…' }).click();
    const editBox = page.getByRole('dialog', { name: /Edit meal/ });
    await editBox.getByLabel('Type a dish, or search your recipes').fill('Fried noodles');
    await editBox.getByRole('button', { name: /Fried noodles/ }).click();
    await page.keyboard.press('Escape'); // closed before the save answers
    await expect(editBox).toHaveCount(0);

    await cellAdd(page, 'Dinner', 'Thursday 7 Jan').click();
    const addBox = page.getByRole('dialog');
    await expect(addBox.getByLabel('Type a dish, or search your recipes')).toBeVisible();
    saving.release();
    // The change and its Undo still arrive, and the box opened since stays open.
    await expect(page.locator('[data-sonner-toast]', { hasText: 'Changed “Congee” to “Fried noodles”' })).toBeVisible();
    await expect(entry(page, 'Fried noodles')).toBeVisible();
    await expect(addBox.getByLabel('Type a dish, or search your recipes')).toBeVisible();
    await page.keyboard.press('Escape');
    await page.unrouteAll({ behavior: 'ignoreErrors' });
  });

  test('the Events row shows only in a week with a whole-day event', async () => {
    await page.goto('/plan?week=2027-02-01');
    // An empty week opens ready to plan; then the same while reading.
    await expect(cellAdd(page, 'Breakfast', 'Monday 1 Feb')).toBeVisible();
    await expect(eventsRow(page)).toHaveCount(0);
    await page.getByRole('button', { name: 'Done' }).click();
    await expect(cellAdd(page, 'Breakfast', 'Monday 1 Feb')).toHaveCount(0);
    await expect(eventsRow(page)).toHaveCount(0);

    await page.getByRole('button', { name: 'Add event' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('What is happening').fill('Ski trip');
    await dialog.getByLabel('From').fill('2027-02-03');
    await dialog.getByLabel('To').fill('2027-02-04');
    await dialog.getByRole('button', { name: 'Add event' }).click();
    const bar = page.getByRole('button', { name: /^Ski trip/ });
    await expect(bar).toBeVisible();
    await expect(eventsRow(page)).toBeVisible();

    await bar.click();
    await dialog.getByRole('button', { name: 'Delete event' }).click();
    await expect(bar).toHaveCount(0);
    await expect(eventsRow(page)).toHaveCount(0);
  });

  test('days already over this week are faded, and still work', async () => {
    const { rows } = (await (await page.request.get('/api/plan?from=2026-11-16&to=2026-11-22')).json()) as { rows: { id: number; name: string }[] };
    const lunch = rows.find((r) => r.name === 'Lunch')!.id;
    const add = async (path: string, data: object) => expect((await page.request.post(`/api/plan/${path}`, { headers: SAME_ORIGIN, data })).status()).toBe(201);
    await add('entries', { dates: ['2026-11-16'], rowId: lunch, text: 'Monday soup' });
    await add('entries', { dates: ['2026-11-17'], rowId: lunch, text: 'Tuesday soup' });
    await add('events', { name: 'Monday dentist', from: '2026-11-16', to: '2026-11-16', kind: 'between', afterRowId: lunch });
    await add('events', { name: 'Tuesday dentist', from: '2026-11-17', to: '2026-11-17', kind: 'between', afterRowId: lunch });
    const monday = entry(page, 'Monday soup');
    const tuesday = entry(page, 'Tuesday soup');
    const heading = (day: string) => page.getByText(day, { exact: true }).locator('..');
    const event = (name: string) => page.getByRole('button', { name });
    const faded = (l: Locator) => expect(l).toHaveCSS('opacity', '0.5');
    const full = (l: Locator) => expect(l).toHaveCSS('opacity', '1');

    // Today is Tuesday 17 Nov: only Monday is over.
    await page.goto('/plan');
    await faded(heading('Mon'));
    await faded(monday);
    await faded(event('Monday dentist'));
    await full(monday.locator('..')); // the cell keeps its background and lines
    for (const l of [heading('Today'), heading('Wed'), tuesday, event('Tuesday dentist')]) await full(l);

    // Full strength while pointed at, or reached with the keyboard.
    for (const l of [monday, event('Monday dentist')]) {
      await l.hover();
      await full(l);
      await page.mouse.move(0, 0);
      await faded(l);
      await l.focus();
      await full(l);
      await l.blur();
      await faded(l);
    }
    // Tabbing to the link inside a meal counts too.
    const pork = entry(page, 'Braised Pork Belly').first(); // Monday's dinner
    await faded(pork);
    await pork.getByRole('link').focus();
    await full(pork);
    await pork.getByRole('link').blur();
    await faded(pork);

    // With its menu open, even when the pointer and focus are elsewhere (Safari doesn't focus a clicked button).
    await page.getByRole('button', { name: 'Edit week' }).click();
    const menu = page.getByRole('button', { name: 'Options for Monday soup' });
    await menu.click();
    await page.mouse.move(0, 0);
    await menu.blur();
    await expect(page.getByRole('menuitem', { name: 'Edit…' })).toBeVisible();
    await full(monday);
    await page.keyboard.press('Escape');
    await faded(monday);

    // It drags like any other meal, at full strength, and is no longer faded on a day ahead.
    const from = (await monday.boundingBox())!;
    const to = (await cellAdd(page, 'Lunch', 'Wednesday 18 Nov').boundingBox())!;
    await page.mouse.move(from.x + 20, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(from.x + 30, from.y + from.height / 2, { steps: 4 });
    await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 12 });
    await full(monday);
    await page.mouse.up();
    await expect(cellAdd(page, 'Lunch', 'Wednesday 18 Nov').locator('..').getByRole('group', { name: 'Monday soup' })).toBeVisible();
    await page.mouse.move(0, 0);
    await full(monday);
    await page.locator('[data-sonner-toast]', { hasText: 'Moved “Monday soup”' }).getByRole('button', { name: 'Undo' }).click();
    await expect(cellAdd(page, 'Lunch', 'Monday 16 Nov').locator('..').getByRole('group', { name: 'Monday soup' })).toBeVisible();
    await faded(monday);

    // It still opens.
    await cellAdd(page, 'Dinner', 'Monday 16 Nov').locator('..').getByRole('link', { name: 'Braised Pork Belly' }).click();
    await expect(page).toHaveURL(new RegExp(`/recipes/${recipeId}$`));

    // The phone's day cards fade the same way; the row of day buttons above them doesn't.
    const size = page.viewportSize()!;
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/plan');
    await faded(page.getByRole('heading', { name: 'Mon 16 Nov' }));
    await faded(monday);
    await faded(event('Monday dentist'));
    await full(page.locator('#day-2026-11-16'));
    await full(page.getByRole('link', { name: 'Mon 16' }));
    for (const l of [page.getByRole('heading', { name: /Today · Tue 17 Nov/ }), page.getByRole('heading', { name: 'Wed 18 Nov' }), tuesday, event('Tuesday dentist')]) await full(l);
    await page.setViewportSize(size);

    // The same week seen on its first day, from the week after and from the week before: nothing is faded.
    for (const now of ['2026-11-16T10:00:00', '2026-11-24T10:00:00', '2026-11-10T10:00:00']) {
      await page.clock.setFixedTime(new Date(now));
      await page.goto('/plan?week=2026-11-16');
      for (const l of [heading(now.startsWith('2026-11-16') ? 'Today' : 'Mon'), heading('Sun'), monday, event('Monday dentist')]) await full(l);
    }
    await page.clock.setFixedTime(NOW);
  });

  test('phone shows one card per day', async ({ browser }) => {
    const phone = (await newMember(browser, 'Phone cook', 'member-password-1', { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })).page;
    await phone.clock.setFixedTime(NOW);
    await phone.goto('/plan');
    await expect(phone.getByRole('heading', { name: /Today · Tue 17 Nov/ })).toBeVisible();
    await phone.getByRole('button', { name: 'Edit week' }).click();
    await phone.getByRole('button', { name: 'Add to Breakfast, Wednesday 18 Nov' }).click();
    await phone.getByLabel('Type a dish, or search your recipes').fill('Oatmeal');
    await phone.getByLabel('Type a dish, or search your recipes').press('Enter');
    await expect(phone.getByRole('group', { name: 'Oatmeal' })).toBeVisible();
    await shot(phone, 'phone-plan');

    // Cooking history opens on the latest weeks (scrolled to the right end).
    await phone.goto(`/recipes/${recipeId}`);
    const history = phone.getByTestId('history-scroll');
    await expect(history).toBeVisible();
    const pos = await history.evaluate((el) => ({ left: el.scrollLeft, width: el.clientWidth, total: el.scrollWidth }));
    expect(pos.total).toBeGreaterThan(pos.width);
    expect(pos.left + pos.width).toBeGreaterThanOrEqual(pos.total - 1);
  });
});
