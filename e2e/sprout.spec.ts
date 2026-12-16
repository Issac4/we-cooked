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
  await expect(page.getByText('Sent to Home in Sprout: 1 new. Review them in its inbox.')).toBeVisible();
  expect(sent).toEqual({ from: expect.stringMatching(/^2027-07-1[12]$/), items: ['雞蛋'], typed: [] });

  // The taller bar still sits above the phone's menu bar.
  const bar = (await page.getByRole('group', { name: 'Copy or share the list' }).boundingBox())!;
  const nav = (await page.getByRole('navigation').last().boundingBox())!;
  expect(bar.y + bar.height).toBeLessThanOrEqual(nav.y);
  await shot(page, 'shopping-list-sprout-phone');
});
