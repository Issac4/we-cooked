import { expect, test } from '@playwright/test';
import { newMember, shot, SAME_ORIGIN } from './helpers';

test('notes: post, edit own, others cannot, guests read only', async ({ browser }) => {
  const a = (await newMember(browser, 'Ah Ma')).page;
  const res = await a.request.post('/api/recipes', { headers: SAME_ORIGIN, data: { title: 'Steamed Egg', steps: [{ section: 'cooking', text: 'Steam 10 minutes.' }] } });
  const { id } = await res.json();

  await a.goto(`/recipes/${id}`);
  const box = a.getByLabel(/Add a note/);
  await box.fill('Strain the eggs for a silky top.');
  await a.getByRole('button', { name: 'Post note' }).click();
  await expect(a.getByText('Strain the eggs for a silky top.')).toBeVisible();
  await expect(box).toHaveValue('');

  await a.getByRole('button', { name: 'Edit', exact: true }).last().click();
  await a.getByLabel('Edit your note').fill('Strain the eggs twice for a silky top.');
  await a.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(a.getByText('Strain the eggs twice for a silky top.')).toBeVisible();
  await expect(a.getByText(/· edited/)).toBeVisible();

  const b = (await newMember(browser, 'Bo')).page;
  await b.goto(`/recipes/${id}`);
  await b.getByLabel(/Add a note/).fill('Cover with a plate, not foil.');
  await b.getByRole('button', { name: 'Post note' }).click();
  const notes = b.getByRole('region', { name: /Notes from the kitchen/ }).getByRole('article');
  await expect(notes.first()).toContainText('Cover with a plate');
  await expect(notes.nth(1)).toContainText('Strain the eggs twice');
  // Bo can manage Bo's note only.
  await expect(notes.first().getByRole('button', { name: 'Edit' })).toBeVisible();
  await expect(notes.nth(1).getByRole('button', { name: 'Edit' })).toHaveCount(0);
  await shot(b, 'notes');

  const guest = await (await browser.newContext()).newPage();
  await guest.goto(`/recipes/${id}`);
  await expect(guest.getByText('Cover with a plate, not foil.')).toBeVisible();
  await expect(guest.getByLabel(/Add a note/)).toHaveCount(0);
  await expect(guest.getByText('to add a note.')).toBeVisible();

  b.on('dialog', (d) => d.accept());
  await notes.first().getByRole('button', { name: 'Delete' }).click();
  await expect(b.getByText('Cover with a plate, not foil.')).toHaveCount(0);
});

test('notes: bold, lists and line breaks are formatted, not shown as symbols', async ({ browser }) => {
  const a = (await newMember(browser, 'Formatter')).page;
  const res = await a.request.post('/api/recipes', { headers: SAME_ORIGIN, data: { title: 'Sloppy Joe 肉醬', steps: [{ section: 'cooking', text: 'Simmer 30 minutes.' }] } });
  const { id } = await res.json();
  const body = [
    '整體都係好食的！',
    '下次記得預備足夠茄汁。',
    '',
    '**筆記 & 下次改進：**',
    '1. **預備足夠茄汁**：唔好額外補糖。',
    '2. **調整落料次序**：',
    '   * **炒乾牛肉**：先炒乾免治牛肉。',
    '   * **炒香番茄膏**：貼鑊底炒 2–3 分鐘。',
    '3. **收汁／隔夜**：開蓋收汁。',
  ].join('\n');
  await a.request.post(`/api/recipes/${id}/comments`, { headers: SAME_ORIGIN, data: { body, rating: 4 } });

  await a.goto(`/recipes/${id}`);
  const note = a
    .getByRole('region', { name: /Notes from the kitchen/ })
    .getByRole('article')
    .first();
  await expect(note.locator('strong', { hasText: '筆記 & 下次改進：' })).toBeVisible();
  await expect(note.locator('ol > li')).toHaveCount(3);
  await expect(note.locator('ol ul > li')).toHaveCount(2);
  await expect(note).not.toContainText('**');
  // A single Enter stays a new line.
  await expect(note.locator('p').first().locator('br')).toHaveCount(1);
  await shot(a, 'notes-formatted');
});

test('ratings: hearts on a note, one vote per member in the score', async ({ browser }) => {
  const a = (await newMember(browser, 'Rater A')).page;
  const res = await a.request.post('/api/recipes', { headers: SAME_ORIGIN, data: { title: 'Butter Mochi Cake', steps: [{ section: 'cooking', text: 'Bake 30 minutes.' }] } });
  const { id } = await res.json();

  await a.goto(`/recipes/${id}`);
  const post = a.getByRole('button', { name: 'Post note' });
  await expect(post).toBeDisabled();
  // Rating alone is enough.
  await a.getByRole('radio', { name: '5 hearts' }).click();
  await expect(a.getByText('5 of 5')).toBeVisible();
  await post.click();
  await expect(a.getByRole('link', { name: /5\.0/ })).toContainText('Rater A 5');

  // A later rating by the same member replaces theirs in the score.
  await a.getByLabel(/Add a note/).fill('A bit sweet; less sugar next time.');
  await a.getByRole('radio', { name: '4 hearts' }).click();
  await post.click();
  await expect(a.getByRole('link', { name: /4\.0/ })).toContainText('Rater A 4');

  const b = (await newMember(browser, 'Rater B')).page;
  await b.goto(`/recipes/${id}`);
  await b.getByRole('radio', { name: '2 hearts' }).click();
  await b.getByRole('button', { name: 'Post note' }).click();
  await expect(b.getByRole('link', { name: /3\.0/ })).toContainText('Rater A 4 · Rater B 2');
  const notes = b.getByRole('region', { name: /Notes from the kitchen/ }).getByRole('article');
  await expect(notes.first().getByRole('img', { name: '2 out of 5 hearts' })).toBeVisible();

  await shot(b, 'ratings-recipe');

  // The card shows the score, and "Highest rated" is a sort option.
  await b.goto('/?sort=rating');
  await expect(b.getByRole('link', { name: /Butter Mochi Cake/ })).toContainText('3.0');
  await shot(b, 'ratings');
});
