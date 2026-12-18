import { and, asc, eq, ne, sql } from 'drizzle-orm';
import { Hono } from 'hono';
import { MergePlace, PlaceInput, placeKey, type Place } from '@wecooked/shared';
import type { Db } from '../db/index.js';
import { planEntries, places } from '../db/schema.js';
import type { AppEnv } from '../env.js';
import { HttpError, humanOnly, parseBody, requireMember } from '../http.js';

type Tx = Db | Parameters<Parameters<Db['transaction']>[0]>[0];

/** The place with this name ("Pizza Hut" also finds "PizzaHut"), created if new. */
export function findOrCreatePlace(db: Tx, name: string, userId: number): { id: number; name: string } {
  const key = placeKey(name);
  if (!key) throw new HttpError(400, 'Name the place', { text: 'Name the place' });
  const found = db.select({ id: places.id, name: places.name }).from(places).where(eq(places.nameKey, key)).get();
  if (found) return found;
  return db
    .insert(places)
    .values({ name: name.trim(), nameKey: key, createdBy: userId, createdAt: Date.now() })
    .returning({ id: places.id, name: places.name })
    .get();
}

export function getPlace(db: Tx, id: number): { id: number; name: string } {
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

function clash(db: Db, name: string, exceptId: number | null) {
  const other = db
    .select({ name: places.name })
    .from(places)
    .where(exceptId === null ? eq(places.nameKey, placeKey(name)) : and(eq(places.nameKey, placeKey(name)), ne(places.id, exceptId)))
    .get();
  if (other) throw new HttpError(409, `“${other.name}” is already on the list. Merge the two instead.`, { name: 'Already on the list' });
}

export function placeRoutes() {
  const app = new Hono<AppEnv>();
  app.use(requireMember);

  app.get('/', (c) => c.json(listPlaces(c.var.db)));

  app.post('/', async (c) => {
    const { name, mapsUrl } = await parseBody(c, PlaceInput);
    const db = c.var.db;
    clash(db, name, null);
    const row = db.insert(places).values({ name, nameKey: placeKey(name), mapsUrl, createdBy: c.var.user!.id, createdAt: Date.now() }).returning().get();
    return c.json({ id: row.id, name: row.name, mapsUrl: row.mapsUrl, timesEaten: 0, lastDate: null } satisfies Place, 201);
  });

  /** Rename or change the link. Every meal at this place, past and future, shows the new name. */
  app.patch('/:id{[0-9]+}', async (c) => {
    const { name, mapsUrl } = await parseBody(c, PlaceInput);
    const db = c.var.db;
    const id = Number(c.req.param('id'));
    getPlace(db, id);
    clash(db, name, id);
    db.update(places).set({ name, nameKey: placeKey(name), mapsUrl }).where(eq(places.id, id)).run();
    return c.json({ ok: true });
  });

  /** Move every meal from this place to another, then drop this one. */
  app.post('/:id{[0-9]+}/merge', humanOnly, async (c) => {
    const { into } = await parseBody(c, MergePlace);
    const db = c.var.db;
    const id = Number(c.req.param('id'));
    if (id === into) throw new HttpError(400, 'Pick a different place to merge into');
    getPlace(db, id);
    const target = getPlace(db, into);
    const moved = db.transaction((tx) => {
      const n = tx.update(planEntries).set({ placeId: into, label: target.name }).where(eq(planEntries.placeId, id)).run().changes;
      tx.delete(places).where(eq(places.id, id)).run();
      return n;
    });
    return c.json({ moved });
  });

  app.delete('/:id{[0-9]+}', humanOnly, (c) => {
    const db = c.var.db;
    const id = Number(c.req.param('id'));
    const used = db.select({ n: sql<number>`count(*)` }).from(planEntries).where(eq(planEntries.placeId, id)).get()!.n;
    if (used) throw new HttpError(409, `This place is on the meal plan ${used === 1 ? 'once' : `${used} times`}. Merge it into another place instead.`);
    if (!db.delete(places).where(eq(places.id, id)).run().changes) throw new HttpError(404, 'Place not found');
    return c.json({ ok: true });
  });

  return app;
}
