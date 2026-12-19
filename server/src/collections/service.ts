import { and, asc, eq, inArray, isNull, ne, sql, type SQL } from 'drizzle-orm';
import { normalizeKey, type Collection, type CollectionColor, type CollectionInput, type CollectionRef } from '@wecooked/shared';
import type { Db } from '../db/index.js';
import { collections, recipeCollections, recipes } from '../db/schema.js';
import { HttpError } from '../errors.js';

/** Collections with how many recipes (not in the Trash) each holds, A–Z. */
function selectCollections(db: Db, where?: SQL): Collection[] {
  return db
    .select({
      id: collections.id,
      name: collections.name,
      color: collections.color,
      description: collections.description,
      // Only recipes that are not in the Trash.
      recipeCount: sql<number>`count(${recipes.id})`,
    })
    .from(collections)
    .leftJoin(recipeCollections, eq(recipeCollections.collectionId, collections.id))
    .leftJoin(recipes, and(eq(recipes.id, recipeCollections.recipeId), isNull(recipes.deletedAt)))
    .where(where)
    .groupBy(collections.id)
    .orderBy(sql`${collections.name} collate nocase`)
    .all()
    .map((c) => ({ ...c, color: c.color as CollectionColor, recipeCount: Number(c.recipeCount) }));
}

export function listCollections(db: Db): Collection[] {
  return selectCollections(db);
}

export function getCollection(db: Db, id: number): Collection {
  const found = selectCollections(db, eq(collections.id, id))[0];
  if (!found) throw new HttpError(404, 'Collection not found');
  return found;
}

export function collectionsOf(db: Db, recipeId: number): CollectionRef[] {
  return db
    .select({ id: collections.id, name: collections.name, color: collections.color })
    .from(recipeCollections)
    .innerJoin(collections, eq(collections.id, recipeCollections.collectionId))
    .where(eq(recipeCollections.recipeId, recipeId))
    .orderBy(asc(collections.name))
    .all()
    .map((c) => ({ ...c, color: c.color as CollectionColor }));
}

/** Recipe ids in a collection (used by the recipe list filter); null if there is no such collection. */
export function recipeIdsIn(db: Db, collectionId: number): number[] | null {
  if (!collectionExists(db, collectionId)) return null;
  return db
    .select({ id: recipeCollections.recipeId })
    .from(recipeCollections)
    .where(eq(recipeCollections.collectionId, collectionId))
    .all()
    .map((r) => r.id);
}

function collectionExists(db: Db, id: number): boolean {
  return !!db.select({ id: collections.id }).from(collections).where(eq(collections.id, id)).get();
}

function refuseDuplicateName(db: Db, name: string, exceptId: number | null): void {
  const sameName = eq(collections.nameKey, normalizeKey(name));
  if (
    db
      .select({ id: collections.id })
      .from(collections)
      .where(exceptId === null ? sameName : and(sameName, ne(collections.id, exceptId)))
      .get()
  ) {
    throw new HttpError(409, 'There is already a collection with that name', { name: 'Already exists' });
  }
}

export function createCollection(db: Db, input: CollectionInput, userId: number): Collection {
  refuseDuplicateName(db, input.name, null);
  const row = db
    .insert(collections)
    .values({ ...input, nameKey: normalizeKey(input.name), createdBy: userId, createdAt: Date.now() })
    .returning({ id: collections.id })
    .get();
  return getCollection(db, row.id);
}

export function updateCollection(db: Db, id: number, input: CollectionInput): Collection {
  refuseDuplicateName(db, input.name, id);
  const changed = db
    .update(collections)
    .set({ ...input, nameKey: normalizeKey(input.name) })
    .where(eq(collections.id, id))
    .run().changes;
  if (!changed) throw new HttpError(404, 'Collection not found');
  return getCollection(db, id);
}

/** Deletes the collection only; its recipes stay. */
export function deleteCollection(db: Db, id: number): void {
  if (!db.delete(collections).where(eq(collections.id, id)).run().changes) throw new HttpError(404, 'Collection not found');
}

/** Adds recipes to a collection; already-added ones are skipped. Returns how many were new. */
export function addToCollection(db: Db, collectionId: number, recipeIds: number[]): number {
  if (!collectionExists(db, collectionId)) throw new HttpError(404, 'Collection not found');
  const ids = [...new Set(recipeIds)];
  const found = db
    .select({ id: recipes.id })
    .from(recipes)
    .where(and(inArray(recipes.id, ids), isNull(recipes.deletedAt)))
    .all();
  if (found.length !== ids.length) throw new HttpError(400, 'Some of those recipes no longer exist');
  const now = Date.now();
  let added = 0;
  db.transaction((tx) => {
    for (const id of ids) {
      added += tx.insert(recipeCollections).values({ recipeId: id, collectionId, addedAt: now }).onConflictDoNothing().run().changes;
    }
  });
  return added;
}

/** Taking out a recipe that is not in the collection is fine (two people tidying at once). */
export function removeFromCollection(db: Db, collectionId: number, recipeId: number): void {
  db.delete(recipeCollections)
    .where(and(eq(recipeCollections.collectionId, collectionId), eq(recipeCollections.recipeId, recipeId)))
    .run();
}
