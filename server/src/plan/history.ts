import { and, asc, desc, eq, gte, inArray, lte, sql } from 'drizzle-orm';
import { addDays, IsoDate, type RecentItem, type RecipeHistory } from '@wecooked/shared';
import type { Db } from '../db/index.js';
import { planEntries, planRows, places, recipes } from '../db/schema.js';
import { HttpError } from '../errors.js';

const today = () => new Date().toISOString().slice(0, 10);

/** The last few different things planned, for one-tap repeats. */
export function recentItems(db: Db): RecentItem[] {
  const rows = db
    .select({ label: planEntries.label, recipeId: planEntries.recipeId, placeId: places.id, placeName: places.name, title: recipes.title, deletedAt: recipes.deletedAt })
    .from(planEntries)
    .leftJoin(recipes, eq(recipes.id, planEntries.recipeId))
    .leftJoin(places, eq(places.id, planEntries.placeId))
    .orderBy(desc(planEntries.createdAt), desc(planEntries.id))
    .limit(200)
    .all();
  const seen = new Set<string>();
  const out: RecentItem[] = [];
  for (const r of rows) {
    const live = r.recipeId !== null && r.deletedAt === null;
    const item: RecentItem = live
      ? { label: r.title!, recipeId: r.recipeId, placeId: null }
      : r.placeId !== null
        ? { label: r.placeName!, recipeId: null, placeId: r.placeId }
        : { label: r.label, recipeId: null, placeId: null };
    const key = item.recipeId ? `r${item.recipeId}` : item.placeId ? `p${item.placeId}` : `t${item.label.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
    if (out.length === 8) break;
  }
  return out;
}

/** The days a recipe was or will be on the plan: the last year and the next two months around "today". */
export function recipeHistory(db: Db, recipeId: number, todayParam: string | undefined): RecipeHistory {
  const asked = IsoDate.safeParse(todayParam ?? today());
  if (!asked.success) throw new HttpError(400, 'Use today as YYYY-MM-DD');
  const days = db
    .select({ date: planEntries.date, row: planRows.name })
    .from(planEntries)
    .innerJoin(planRows, eq(planRows.id, planEntries.rowId))
    .where(and(eq(planEntries.recipeId, recipeId), gte(planEntries.date, addDays(asked.data, -371)), lte(planEntries.date, addDays(asked.data, 60))))
    .orderBy(asc(planEntries.date))
    .all();
  return { days };
}

/** How often and when each recipe was cooked: meal-plan entries up to today. */
export function cookedStats(db: Db, recipeIds: number[]): Map<number, { times: number; last: string }> {
  const out = new Map<number, { times: number; last: string }>();
  if (!recipeIds.length) return out;
  const rows = db
    .select({ recipeId: planEntries.recipeId, times: sql<number>`count(*)`, last: sql<string>`max(${planEntries.date})` })
    .from(planEntries)
    .where(and(inArray(planEntries.recipeId, recipeIds), lte(planEntries.date, today())))
    .groupBy(planEntries.recipeId)
    .all();
  for (const r of rows) if (r.recipeId !== null) out.set(r.recipeId, { times: r.times, last: r.last });
  return out;
}
