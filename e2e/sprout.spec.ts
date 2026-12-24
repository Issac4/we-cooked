import { expect, test } from '@playwright/test';
import { newMember, shot } from './helpers';

// A week no other test plans in.
const WED = '2027-07-14';

// The server talks to Sprout (covered by server/src/sprout.test.ts); here its answers are stood in for.
test('shopping list: send the ticked items to Sprout', async ({ browser }) => {
  const { page } = await newMember(browser, 'Sender', 'member-password-1', { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const headers = { origin: new URL(page.url()).origin };
  const ing = (name: string, quantity: number, unit: string) => ({ name, quantity, unit, note: '' });
  const recipe = await page.request.post('/api/recipes', {
    headers,
    data: { title: '番茄炒蛋 (Sprout)', ingredients: [{ name: '', items: [ing('雞蛋', 3, '個'), ing('番茄', 4, '個')] }], steps: [{ section: 'cooking', text: 'Cook.' }] },
  });
  const { rows } = (await (await page.request.get(`/api/plan?from=${WED}&to=${WED}`)).json()) as { rows: { id: number; name: string }[] };
  await page.request.post('/api/plan/entries', { headers, data: { dates: [WED], rowId: rows.find((r) => r.name === 'Dinner')!.id, recipeId: (await recipe.json()).id } });

  // Not connected: no button.
  await page.goto(`/plan/shopping?week=${WED}`);
  await expect(page.getByRole('button', { name: 'Copy list (2)' })).toBeVisible();
  await expect(page.getByRole('button', { name: /Send to Sprout/ })).toHaveCount(0);

  let sent: unknown;
  let fail = true;
  await page.route('**/api/plan/sprout', async (route) => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { url: 'https://sprout.test' } });
    sent = route.request().postDataJSON();
    return fail ? route.fulfill({ status: 409, json: { error: 'Could not reach Sprout.' } }) : route.fulfill({ json: { list: 'Home', added: 1, updated: 0, unchanged: 0, removed: 0 } });
  });
  await page.reload();
  await page.getByRole('checkbox', { name: '番茄' }).uncheck();
  const button = page.getByRole('button', { name: 'Send to Sprout (1)' });
  await button.click();
  await expect(page.getByText('Could not reach Sprout.')).toBeVisible();
  fail = false;
  await button.click();
  await expect(page.getByText(/sent to Home in Sprout: 1 new\. Review them in its inbox\./)).toBeVisible();
  const { days } = sent as { days: string[] };
  expect(sent).toEqual({ days: expect.any(Array), items: ['雞蛋'], typed: [] });
  expect(days).toHaveLength(7);
  expect(days).toContain(WED);

  // Only some days: those are the ones sent, and the notice names them.
  await page.getByRole('button', { name: 'Clear days' }).click();
  await expect(button).toHaveCount(0);
  await page.getByRole('button', { name: 'Thursday 15 Jul' }).click();
  await page.getByRole('button', { name: 'Wednesday 14 Jul' }).click();
  await button.click();
  await expect(page.getByText(/^Wed, Thu \(.* Jul 2027\) sent to Home in Sprout/)).toBeVisible();
  expect(sent).toEqual({ days: [WED, '2027-07-15'], items: ['雞蛋'], typed: [] });

  // The taller bar still sits above the phone's menu bar.
  const bar = (await page.getByRole('group', { name: 'Copy or share the list' }).boundingBox())!;
  const nav = (await page.getByRole('navigation').last().boundingBox())!;
  expect(bar.y + bar.height).toBeLessThanOrEqual(nav.y);
  await shot(page, 'shopping-list-sprout-phone');
});

// Sprout can be slow: the answer still shows after leaving, names its week, and only that week looks busy.
test('shopping list: a slow send to Sprout, on a tablet', async ({ browser }) => {
  const { page } = await newMember(browser, 'SlowSender', 'member-password-1', { viewport: { width: 820, height: 1180 } });
  const headers = { origin: new URL(page.url()).origin };
  const WEEK = '2027-08-11';
  const recipe = await page.request.post('/api/recipes', {
    headers,
    data: {
      title: 'Slow soup (Sprout)',
      ingredients: [
        {
          name: '',
          items: ['Leek', 'Carrot', 'Celery', 'Potato', 'Onion', 'Garlic', 'Thyme', 'Bay leaf', 'Stock', 'Cream', 'Butter', 'Bread'].map((name) => ({ name, quantity: 1, unit: '', note: '' })),
        },
      ],
      steps: [{ section: 'cooking', text: 'Cook.' }],
    },
  });
  const { rows } = (await (await page.request.get(`/api/plan?from=${WEEK}&to=${WEEK}`)).json()) as { rows: { id: number; name: string }[] };
  await page.request.post('/api/plan/entries', { headers, data: { dates: [WEEK], rowId: rows.find((r) => r.name === 'Dinner')!.id, recipeId: (await recipe.json()).id } });

  let release: () => void = () => {};
  await page.route('**/api/plan/sprout', async (route) => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { url: 'https://sprout.test' } });
    await new Promise<void>((r) => (release = r));
    return route.fulfill({ json: { list: 'Home', added: 1, updated: 0, unchanged: 0, removed: 0 } });
  });
  await page.goto(`/plan/shopping?week=${WEEK}`);
  await page.getByRole('button', { name: 'Send to Sprout (12)' }).click();
  await expect(page.getByRole('button', { name: 'Sending…' })).toBeVisible();

  // Another week: not shown as sending, and cannot send until the first is done.
  await page.getByRole('button', { name: 'Next week' }).click();
  await expect(page.getByRole('button', { name: 'Sending…' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Previous week' }).click();

  // Leave the page before Sprout answers.
  await page.getByRole('link', { name: 'Meal plan' }).first().click();
  await expect(page).toHaveURL(/\/plan(\?|$)/);
  release();
  await expect(page.getByText(/sent to Home in Sprout: 1 new/)).toBeVisible();

  // Back on the list, notices sit above the bar, however it wraps.
  await page.goto(`/plan/shopping?week=${WEEK}`);
  await page.unroute('**/api/plan/sprout');
  await page.route('**/api/plan/sprout', (route) =>
    route.request().method() === 'GET' ? route.fulfill({ json: { url: 'https://sprout.test' } }) : route.fulfill({ status: 409, json: { error: 'Could not reach Sprout.' } }),
  );
  await page.reload();
  await page.getByRole('button', { name: 'Send to Sprout (12)' }).click();
  const toast = page.locator('[data-sonner-toast]').filter({ hasText: 'Could not reach Sprout.' });
  await expect(toast).toBeVisible();
  const bar = (await page.getByRole('group', { name: 'Copy or share the list' }).boundingBox())!;
  // The list is long, so the bar is stuck to the bottom of the screen.
  expect(bar.y + bar.height).toBeGreaterThan(1180 - 100);
  // Measured once the notice has finished sliding in.
  await expect
    .poll(async () => {
      const b = (await toast.boundingBox())!;
      return b.y + b.height;
    })
    .toBeLessThanOrEqual(bar.y);
  await shot(page, 'shopping-list-sprout-tablet');
});
