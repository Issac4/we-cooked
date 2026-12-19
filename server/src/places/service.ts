import { and, asc, eq, ne, sql } from 'drizzle-orm';
import type { z } from 'zod';
import { placeKey, type Place, type PlaceInput } from '@wecooked/shared';
import type { Db, Tx } from '../db/index.js';
import { planEntries, places } from '../db/schema.js';
import { HttpError } from '../errors.js';

/** The place with this name ("Pizza Hut" also finds "PizzaHut"), created if new. */
export function findOrCreatePlace(db: Db | Tx, name: string, userId: number): { id: number; name: string } {
  const key = placeKey(name);
  if (!key) throw new HttpError(400, 'Name the place', { text: 'Name the place' });
  const found = db.select({ id: places.id, name: places.name }).from(places).where(eq(places.nameKey, key)).get();
  if (found) return found;
  return db.insert(places).values({ name: name.trim(), nameKey: key, createdBy: userId, createdAt: Date.now() }).returning({ id: places.id, name: places.name }).get();
}

export function getPlace(db: Db | Tx, id: number): { id: number; name: string } {
  const p = db.select({ id: places.id, name: places.name }).from(places).where(eq(places.id, id)).get();
  if (!p) throw new HttpError(404, 'That place no longer exists');
  return p;
}

/** Every place, A–Z, with how often and when the household last ate there. */
export function listPlaces(db: Db): Place[] {
  return db
    .select({
      id: places.id,
      name: places.name,
      mapsUrl: places.mapsUrl,
      timesEaten: sql<number>`count(${planEntries.id})`,
      lastDate: sql<string | null>`max(${planEntries.date})`,
    })
    .from(places)
    .leftJoin(planEntries, eq(planEntries.placeId, places.id))
    .groupBy(places.id)
    .orderBy(asc(sql`${places.name} collate nocase`))
    .all();
}

/** A place's details once checked (a blank link is null). */
type PlaceValues = z.output<typeof PlaceInput>;

function refuseDuplicate(db: Db, name: string, exceptId: number | null): void {
  const sameName = eq(places.nameKey, placeKey(name));
  const other = db
    .select({ name: places.name })
    .from(places)
    .where(exceptId === null ? sameName : and(sameName, ne(places.id, exceptId)))
    .get();
  if (other) throw new HttpError(409, `“${other.name}” is already on the list. Merge the two instead.`, { name: 'Already on the list' });
}

export function createPlace(db: Db, { name, mapsUrl }: PlaceValues, userId: number): Place {
  refuseDuplicate(db, name, null);
  const row = db
    .insert(places)
    .values({ name, nameKey: placeKey(name), mapsUrl, createdBy: userId, createdAt: Date.now() })
    .returning()
    .get();
  return { id: row.id, name: row.name, mapsUrl: row.mapsUrl, timesEaten: 0, lastDate: null };
}

/** Rename or change the link. Every meal at this place, past and future, shows the new name. */
export function updatePlace(db: Db, id: number, { name, mapsUrl }: PlaceValues): void {
  getPlace(db, id);
  refuseDuplicate(db, name, id);
  db.update(places)
    .set({ name, nameKey: placeKey(name), mapsUrl })
    .where(eq(places.id, id))
    .run();
}

/** Moves every meal from this place to another, then drops this one. Returns how many meals moved. */
export function mergePlace(db: Db, id: number, into: number): number {
  if (id === into) throw new HttpError(400, 'Pick a different place to merge into');
  getPlace(db, id);
  const target = getPlace(db, into);
  return db.transaction((tx) => {
    const moved = tx.update(planEntries).set({ placeId: into, label: target.name }).where(eq(planEntries.placeId, id)).run().changes;
    tx.delete(places).where(eq(places.id, id)).run();
    return moved;
  });
}

/** Only a place no meal uses; one in use is merged instead. */
export function deletePlace(db: Db, id: number): void {
  const used = db
    .select({ n: sql<number>`count(*)` })
    .from(planEntries)
    .where(eq(planEntries.placeId, id))
    .get()!.n;
  if (used) throw new HttpError(409, `This place is on the meal plan ${used === 1 ? 'once' : `${used} times`}. Merge it into another place instead.`);
  if (!db.delete(places).where(eq(places.id, id)).run().changes) throw new HttpError(404, 'Place not found');
}
