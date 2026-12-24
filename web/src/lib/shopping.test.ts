import { describe, expect, it } from 'vitest';
import type { ShoppingList } from '@wecooked/shared';
import { daysFromUrl, daysLabel, shoppingForDays } from './shopping';

const [MON, TUE, THU] = ['2026-12-14', '2026-12-15', '2026-12-17'] as const;
const WEEK = ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20'];
const meal = (date: string, optional = false) => ({ date, row: 'Dinner', title: `Meal ${date}`, amount: '', optional });

const list: ShoppingList = {
  from: MON,
  to: '2026-12-20',
  meals: 4,
  mealsByDay: { [MON]: 1, [TUE]: 1, [THU]: 2 },
  items: [
    { name: 'Beef', staple: false, optional: false, uses: [meal(MON), meal(THU), meal(THU)] },
    { name: 'Syrup', staple: false, optional: false, uses: [meal(MON, true), meal(TUE), meal(THU)] },
    { name: 'Onion', staple: true, optional: false, uses: [meal(MON), meal(TUE)] },
  ],
  typed: [
    { name: 'Toast', slots: [MON, THU].map((date) => ({ date, row: 'Lunch' })) },
    { name: 'Greens', slots: [{ date: TUE, row: 'Dinner' }] },
  ],
};

describe('days in the address', () => {
  it('means every day unless some of this week are named', () => {
    expect(daysFromUrl(null, MON)).toEqual(WEEK);
    expect(daysFromUrl(`${THU},${MON},2027-01-01`, MON)).toEqual([MON, THU]);
    expect(daysFromUrl('', MON)).toEqual([]);
    // Mistyped, or left over from another week.
    expect(daysFromUrl('foo', MON)).toEqual(WEEK);
    expect(daysFromUrl('2027-01-01', MON)).toEqual(WEEK);
  });

  it('are named with their week', () => {
    expect(daysLabel(WEEK, MON)).toBe('14 – 20 Dec 2026');
    expect(daysLabel([MON, THU], MON)).toBe('Mon, Thu (14 – 20 Dec 2026)');
  });
});

describe('shopping for some days', () => {
  it('changes nothing for the whole week', () => {
    expect(shoppingForDays(list, WEEK)).toEqual(list);
  });

  it('keeps what those days need, recounted and most used first', () => {
    const early = shoppingForDays(list, [MON, TUE]);
    expect(early.meals).toBe(2);
    expect(early.items.map((i) => [i.name, i.uses.length])).toEqual([
      ['Onion', 2],
      ['Syrup', 2],
      ['Beef', 1],
    ]);
    expect(early.typed.map((t) => [t.name, t.slots.length])).toEqual([
      ['Greens', 1],
      ['Toast', 1],
    ]);
    const late = shoppingForDays(list, [THU]);
    expect(late.items.map((i) => i.name)).toEqual(['Beef', 'Syrup']);
    expect(late.typed.map((t) => t.name)).toEqual(['Toast']);
    expect(shoppingForDays(list, [])).toMatchObject({ meals: 0, items: [], typed: [] });
  });

  it('is optional when every meal on those days can do without it', () => {
    const syrup = (days: string[]) => shoppingForDays(list, days).items.find((i) => i.name === 'Syrup')!.optional;
    expect(syrup([MON])).toBe(true);
    expect(syrup([MON, TUE])).toBe(false);
  });
});
