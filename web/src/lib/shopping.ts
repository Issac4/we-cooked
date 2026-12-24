import type { ShoppingList } from '@wecooked/shared';
import { dayInfo, rangeLabel, weekDays } from './plan';

/** The chosen days of a week from ?days=2026-12-14,2026-12-15. No choice, or one with no day of this week, means every day; an empty one means none. */
export function daysFromUrl(value: string | null, start: string): string[] {
  const week = weekDays(start).map((d) => d.iso);
  if (value === null) return week;
  const asked = value.split(',');
  const chosen = week.filter((d) => asked.includes(d));
  return chosen.length || value === '' ? chosen : week;
}

/** "14 – 20 Dec 2026", or "Mon, Wed (14 – 20 Dec 2026)" when only some days are chosen. */
export function daysLabel(days: string[], start: string): string {
  const week = rangeLabel(start);
  return days.length === 7 ? week : `${days.map((d) => dayInfo(d).dow).join(', ')} (${week})`;
}

/** The week's list with only what the chosen days need: counts, "for which meals" and the order all follow. */
export function shoppingForDays(list: ShoppingList, days: string[]): ShoppingList {
  const on = new Set(days);
  // Most used first, then by name: the order the server uses.
  const zh = new Intl.Collator('zh-Hant');
  return {
    ...list,
    meals: days.reduce((n, d) => n + (list.mealsByDay[d] ?? 0), 0),
    items: list.items
      .map((i) => ({ ...i, uses: i.uses.filter((u) => on.has(u.date)) }))
      .filter((i) => i.uses.length)
      // Needed on Thursday but optional on Monday: optional when shopping for Monday only.
      .map((i) => ({ ...i, optional: i.uses.every((u) => u.optional) }))
      .sort((a, b) => b.uses.length - a.uses.length || zh.compare(a.name, b.name)),
    typed: list.typed
      .map((t) => ({ ...t, slots: t.slots.filter((s) => on.has(s.date)) }))
      .filter((t) => t.slots.length)
      .sort((a, b) => b.slots.length - a.slots.length || zh.compare(a.name, b.name)),
  };
}
