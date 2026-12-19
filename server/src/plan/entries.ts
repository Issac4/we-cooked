import { and, asc, eq, gte, inArray, isNull, lte, max, sql, type SQL } from 'drizzle-orm';
import type { z } from 'zod';
import { addDays, toTime, type AddEntries, type EditEntry, type MoveEntry, type PlanEntry, type RestoreEntry } from '@wecooked/shared';
import type { Db, Tx } from '../db/index.js';
import { planEntries, places, recipes } from '../db/schema.js';
import { HttpError } from '../errors.js';
import { findOrCreatePlace, getPlace } from '../places/service.js';
import { requireRow } from './rows.js';

/** Entries with the recipe's or place's current name; a trashed recipe shows as plain text. */
function selectEntries(db: Db | Tx, where: SQL): PlanEntry[] {
  return db
    .select({
      id: planEntries.id,
      date: planEntries.date,
      rowId: planEntries.rowId,
      position: planEntries.position,
      recipeId: sql<number | null>`case when ${recipes.deletedAt} is null then ${recipes.id} end`,
      label: sql<string>`coalesce(case when ${recipes.deletedAt} is null then ${recipes.title} end, ${places.name}, ${planEntries.label})`,
      placeId: places.id,
      mapsUrl: places.mapsUrl,
      eatingOut: sql<boolean>`${places.id} is not null`.mapWith(Boolean),
    })
    .from(planEntries)
    .leftJoin(recipes, eq(recipes.id, planEntries.recipeId))
    .leftJoin(places, eq(places.id, planEntries.placeId))
    .where(where)
    .orderBy(asc(planEntries.date), asc(planEntries.position), asc(planEntries.id))
    .all();
}

export function entriesBetween(db: Db | Tx, from: string, to: string): PlanEntry[] {
  return selectEntries(db, and(gte(planEntries.date, from), lte(planEntries.date, to))!);
}

function entryById(db: Db, id: number): PlanEntry {
  const entry = selectEntries(db, eq(planEntries.id, id))[0];
  if (!entry) throw new HttpError(404, 'That entry was already removed');
  return entry;
}

function nextPosition(db: Db | Tx, date: string, rowId: number): number {
  const m = db
    .select({ m: max(planEntries.position) })
    .from(planEntries)
    .where(and(eq(planEntries.date, date), eq(planEntries.rowId, rowId)))
    .get()?.m;
  return (m ?? -1) + 1;
}

function isLiveRecipe(db: Db | Tx, id: number): boolean {
  return !!db
    .select({ id: recipes.id })
    .from(recipes)
    .where(and(eq(recipes.id, id), isNull(recipes.deletedAt)))
    .get();
}

/** The recipe, place and stored label for a meal's content. Run inside a transaction (it may add a place). */
function resolveContent(tx: Tx, input: EditEntry, userId: number): { recipeId: number | null; placeId: number | null; label: string } {
  if (input.recipeId !== null) {
    const recipe = tx
      .select({ title: recipes.title })
      .from(recipes)
      .where(and(eq(recipes.id, input.recipeId), isNull(recipes.deletedAt)))
      .get();
    if (!recipe) throw new HttpError(404, 'Recipe not found');
    return { recipeId: input.recipeId, placeId: null, label: recipe.title };
  }
  if (input.placeId !== null) {
    const place = getPlace(tx, input.placeId);
    return { recipeId: null, placeId: place.id, label: place.name };
  }
  if (input.eatingOut) {
    const place = findOrCreatePlace(tx, input.text, userId);
    return { recipeId: null, placeId: place.id, label: place.name };
  }
  return { recipeId: null, placeId: null, label: input.text };
}

/** Adds the same recipe, place or text to one or more days in a row. */
export function addEntries(db: Db, input: AddEntries, userId: number): PlanEntry[] {
  requireRow(db, input.rowId);
  const dates = [...new Set(input.dates)];
  const ids = db.transaction((tx) => {
    const content = resolveContent(tx, input, userId);
    return dates.map(
      (date) =>
        tx
          .insert(planEntries)
          .values({ date, rowId: input.rowId, ...content, position: nextPosition(tx, date, input.rowId), createdBy: userId, createdAt: Date.now() })
          .returning({ id: planEntries.id })
          .get().id,
    );
  });
  return selectEntries(db, inArray(planEntries.id, ids));
}

/** Changes what the meal is (recipe, place or text); it stays in its cell. */
export function editEntry(db: Db, id: number, input: EditEntry, userId: number): PlanEntry {
  db.transaction((tx) => {
    if (!tx.select({ id: planEntries.id }).from(planEntries).where(eq(planEntries.id, id)).get()) throw new HttpError(404, 'That entry was already removed');
    tx.update(planEntries)
      .set(resolveContent(tx, input, userId))
      .where(eq(planEntries.id, id))
      .run();
  });
  return entryById(db, id);
}

/** Undo a removal: puts the meal back where it was. A recipe or place gone since then leaves its name as text. */
export function restoreEntry(db: Db, input: RestoreEntry, userId: number): PlanEntry {
  requireRow(db, input.rowId);
  const recipeId = input.recipeId !== null && isLiveRecipe(db, input.recipeId) ? input.recipeId : null;
  const placeId = input.placeId !== null && db.select({ id: places.id }).from(places).where(eq(places.id, input.placeId)).get() ? input.placeId : null;
  const { id } = db
    .insert(planEntries)
    .values({ date: input.date, rowId: input.rowId, position: input.position, recipeId, placeId, label: input.label, createdBy: userId, createdAt: Date.now() })
    .returning({ id: planEntries.id })
    .get();
  return entryById(db, id);
}

/** Moves a meal to another cell, or copies it there. Returns the id of the meal in its new place. */
export function moveEntry(db: Db, id: number, { date, rowId, copy, position: at }: z.output<typeof MoveEntry>, userId: number): number {
  const entry = db.select().from(planEntries).where(eq(planEntries.id, id)).get();
  if (!entry) throw new HttpError(404, 'That entry was already removed');
  requireRow(db, rowId);
  const position = at ?? nextPosition(db, date, rowId);
  if (copy) {
    return db
      .insert(planEntries)
      .values({ date, rowId, recipeId: entry.recipeId, placeId: entry.placeId, label: entry.label, position, createdBy: userId, createdAt: Date.now() })
      .returning({ id: planEntries.id })
      .get().id;
  }
  db.update(planEntries).set({ date, rowId, position }).where(eq(planEntries.id, entry.id)).run();
  return entry.id;
}

/** Marks a meal as eaten out (joining or adding the place of that name), or back to cooked at home. */
export function markEatingOut(db: Db, id: number, eatingOut: boolean, userId: number): void {
  const entry = db.select().from(planEntries).where(eq(planEntries.id, id)).get();
  if (!entry) throw new HttpError(404, 'That entry was already removed');
  // A recipe in the Trash shows as plain text, so it can be marked like any other text.
  if (eatingOut && entry.recipeId !== null && isLiveRecipe(db, entry.recipeId)) {
    throw new HttpError(400, 'A recipe is cooked at home. Add the restaurant as text instead.');
  }
  db.transaction((tx) => {
    if (eatingOut) {
      if (entry.placeId !== null) return;
      const place = findOrCreatePlace(tx, entry.label, userId);
      // Now a restaurant: drop the link to the trashed recipe, so restoring it later does not undo this.
      tx.update(planEntries).set({ recipeId: null, placeId: place.id, label: place.name }).where(eq(planEntries.id, entry.id)).run();
    } else if (entry.placeId !== null) {
      // Back to plain text, under the place's current name.
      const name = tx.select({ name: places.name }).from(places).where(eq(places.id, entry.placeId)).get()?.name ?? entry.label;
      tx.update(planEntries).set({ placeId: null, label: name }).where(eq(planEntries.id, entry.id)).run();
    }
  });
}

/** Removing something already gone is fine (two people tidying up at once). */
export function removeEntry(db: Db, id: number): void {
  db.delete(planEntries).where(eq(planEntries.id, id)).run();
}

/** Copies a week's meals into an empty week. Returns how many were copied. */
export function copyWeek(db: Db, from: string, to: string, userId: number): number {
  const shift = (toTime(to) - toTime(from)) / 86_400_000;
  // Checked and copied in one transaction, so two copies at once cannot both land.
  return db.transaction((tx) => {
    if (entriesBetween(tx, to, addDays(to, 6)).length) {
      throw new HttpError(409, 'This week already has meals planned. Clear it first, or add to it by hand.');
    }
    const source = tx
      .select()
      .from(planEntries)
      .where(and(gte(planEntries.date, from), lte(planEntries.date, addDays(from, 6))))
      .all();
    if (!source.length) throw new HttpError(400, 'That week has nothing to copy');
    for (const e of source) {
      tx.insert(planEntries)
        .values({ date: addDays(e.date, shift), rowId: e.rowId, recipeId: e.recipeId, placeId: e.placeId, label: e.label, position: e.position, createdBy: userId, createdAt: Date.now() })
        .run();
    }
    return source.length;
  });
}
