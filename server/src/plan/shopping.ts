import { inArray } from 'drizzle-orm';
import { formatQuantity, MAX_STAPLES, NEVER_SHOPPED, shoppingKey, type Ingredient, type ShoppingItem, type ShoppingList, type ShoppingTyped } from '@wecooked/shared';
import type { Db } from '../db/index.js';
import { recipes } from '../db/schema.js';
import { HttpError } from '../errors.js';
import { getSettings, saveSettings } from '../settings/service.js';
import { entriesBetween } from './entries.js';
import { checkPlanRange } from './range.js';
import { eventsBetween } from './events.js';
import { rowsInOrder } from './rows.js';

const NEVER = new Set(NEVER_SHOPPED.map(shoppingKey));
const OPTIONAL = /可選|可省|optional/i;

/** "200 g", "1½ 個"; "" when not measured (適量). */
function amountOf(i: Ingredient): string {
  if (i.quantity === null) return '';
  return `${formatQuantity(i.quantity)} ${i.unit}`.trim();
}

/**
 * What to buy for the planned meals between two dates: every ingredient of the planned recipes,
 * counted once per meal, plus typed meals grouped by their text. Eating out and away days are skipped.
 */
export function shoppingList(db: Db, fromDate: unknown, toDate: unknown): ShoppingList {
  const { from, to } = checkPlanRange(fromDate, toDate);
  const rows = rowsInOrder(db);
  const rowName = new Map(rows.map((r) => [r.id, r.name]));
  const away = eventsBetween(db, from, to).filter((e) => e.away);
  const isAway = (date: string) => away.some((e) => e.from <= date && date <= e.to);
  // In day order, then by row order, so "for which meals" reads Sun → Sat.
  const rowPos = new Map(rows.map((r, i) => [r.id, i]));
  const entries = entriesBetween(db, from, to)
    .filter((e) => !e.eatingOut && !isAway(e.date))
    .sort((a, b) => a.date.localeCompare(b.date) || (rowPos.get(a.rowId) ?? 0) - (rowPos.get(b.rowId) ?? 0) || a.position - b.position);

  const ids = [...new Set(entries.flatMap((e) => (e.recipeId === null ? [] : [e.recipeId])))];
  const ingredients = new Map(
    ids.length
      ? db
          .select({ id: recipes.id, ingredients: recipes.ingredients })
          .from(recipes)
          .where(inArray(recipes.id, ids))
          .all()
          .map((r) => [r.id, r.ingredients.flatMap((s) => s.items)])
      : [],
  );
  const staples = new Set(getSettings(db).staples.map(shoppingKey));

  const items = new Map<string, ShoppingItem>();
  const typed = new Map<string, ShoppingTyped>();
  let meals = 0;
  const mealsByDay: Record<string, number> = {};
  for (const e of entries) {
    const row = rowName.get(e.rowId) ?? '';
    if (e.recipeId === null) {
      const key = shoppingKey(e.label);
      if (!typed.has(key)) typed.set(key, { name: e.label.trim(), slots: [] });
      typed.get(key)!.slots.push({ date: e.date, row });
      continue;
    }
    meals++;
    mealsByDay[e.date] = (mealsByDay[e.date] ?? 0) + 1;
    // A recipe can list the same thing twice (生抽 in the marinade and the sauce): one use, amounts joined.
    const inMeal = new Map<string, { name: string; amounts: string[]; optional: boolean }>();
    for (const i of ingredients.get(e.recipeId) ?? []) {
      const key = shoppingKey(i.name);
      if (!key || NEVER.has(key)) continue;
      const seen = inMeal.get(key) ?? { name: i.name.trim(), amounts: [], optional: true };
      const amount = amountOf(i);
      if (amount) seen.amounts.push(amount);
      seen.optional &&= OPTIONAL.test(i.note);
      inMeal.set(key, seen);
    }
    for (const [key, use] of inMeal) {
      const item = items.get(key) ?? { name: use.name, staple: staples.has(key), optional: true, uses: [] };
      item.optional &&= use.optional;
      item.uses.push({ date: e.date, row, title: e.label, amount: use.amounts.join(' + '), optional: use.optional });
      items.set(key, item);
    }
  }

  const zh = new Intl.Collator('zh-Hant');
  return {
    from,
    to,
    meals,
    mealsByDay,
    items: [...items.values()].sort((a, b) => b.uses.length - a.uses.length || zh.compare(a.name, b.name)),
    typed: [...typed.values()].sort((a, b) => b.slots.length - a.slots.length || zh.compare(a.name, b.name)),
  };
}

/** Mark or unmark an ingredient as usually at home. Read and written in one go so two people never undo each other. */
export function setStaple(db: Db, name: string, staple: boolean): string[] {
  return db.transaction((tx) => {
    const current = getSettings(tx);
    const key = shoppingKey(name);
    const others = current.staples.filter((s) => shoppingKey(s) !== key);
    const next = staple ? [...others, name.trim()] : others;
    // Past the settings limit the whole settings record would fail to load: refuse instead.
    if (next.length > MAX_STAPLES) throw new HttpError(400, `You can mark at most ${MAX_STAPLES} items as usually at home`);
    saveSettings(tx, { ...current, staples: next });
    return next;
  });
}
