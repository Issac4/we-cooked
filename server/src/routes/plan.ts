import { and, asc, desc, eq, gte, isNull, lte, max, sql } from 'drizzle-orm';
import { Hono } from 'hono';
import {
  AddEntries,
  addDays,
  CopyWeek,
  EditEntry,
  EventInput,
  IsoDate,
  MarkEatingOut,
  MoveEntry,
  MoveEvent,
  RestoreEntry,
  RowInput,
  RowOrder,
  SendToSprout,
  StapleInput,
  toTime,
  type PlanEntry,
  type PlanEvent,
  type PlanView,
  type RecentItem,
  type RecipeHistory,
} from '@wecooked/shared';
import type { Db } from '../db/index.js';
import { planEntries, planEvents, planRows, places, recipes, settings } from '../db/schema.js';
import type { AppEnv } from '../env.js';
import { HttpError, humanOnly, parseBody, requireMember } from '../http.js';
import { findOrCreatePlace, getPlace } from './places.js';
import { getSettings, holidaysBetween } from './settings.js';
import { setStaple, shoppingList } from './shopping.js';
import { sendToSprout } from '../sprout.js';

const MAX_RANGE_DAYS = 62;

export function seedDefaultRows(db: Db): void {
  if (db.select().from(settings).where(eq(settings.key, 'seeded_rows')).get()) return;
  db.transaction((tx) => {
    ['Breakfast', 'Lunch', 'Dinner'].forEach((name, position) => tx.insert(planRows).values({ name, position }).run());
    tx.insert(settings).values({ key: 'seeded_rows', value: true }).run();
  });
}

function checkRange(from: string | undefined, to: string | undefined): { from: string; to: string } {
  const f = IsoDate.safeParse(from);
  const t = IsoDate.safeParse(to);
  if (!f.success || !t.success) throw new HttpError(400, 'Use from and to as YYYY-MM-DD');
  const days = (toTime(t.data) - toTime(f.data)) / 86_400_000;
  if (days < 0) throw new HttpError(400, 'from must be on or before to');
  if (days > MAX_RANGE_DAYS) throw new HttpError(400, `Ask for at most ${MAX_RANGE_DAYS} days at a time`);
  return { from: f.data, to: t.data };
}

/** Entries with the recipe's or place's current name; a trashed recipe shows as plain text. */
export function entriesBetween(db: Db | Tx, from: string, to: string): PlanEntry[] {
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
    .where(and(gte(planEntries.date, from), lte(planEntries.date, to)))
    .orderBy(asc(planEntries.date), asc(planEntries.position), asc(planEntries.id))
    .all();
}

const EVENT_COLUMNS = {
  id: planEvents.id,
  name: planEvents.name,
  from: planEvents.fromDate,
  to: planEvents.toDate,
  away: planEvents.away,
  kind: planEvents.kind,
  afterRowId: planEvents.afterRowId,
  time: planEvents.time,
  durationMin: planEvents.durationMin,
  color: sql<PlanEvent['color']>`${planEvents.color}`,
};

export function eventsBetween(db: Db, from: string, to: string): PlanEvent[] {
  return db
    .select(EVENT_COLUMNS)
    .from(planEvents)
    .where(and(lte(planEvents.fromDate, to), gte(planEvents.toDate, from)))
    .orderBy(asc(planEvents.fromDate), asc(planEvents.id))
    .all();
}

export function rowsInOrder(db: Db) {
  return db.select().from(planRows).orderBy(asc(planRows.position), asc(planRows.id)).all();
}

export function planView(db: Db, from: string, to: string): PlanView {
  const s = getSettings(db);
  return {
    from,
    to,
    rows: rowsInOrder(db),
    entries: entriesBetween(db, from, to),
    events: eventsBetween(db, from, to),
    holidays: holidaysBetween(s, from, to),
    weekStart: s.weekStart,
    eventColorNames: s.eventColorNames,
  };
}

function nextPosition(db: Db | Parameters<Parameters<Db['transaction']>[0]>[0], date: string, rowId: number): number {
  const m = db
    .select({ m: max(planEntries.position) })
    .from(planEntries)
    .where(and(eq(planEntries.date, date), eq(planEntries.rowId, rowId)))
    .get()?.m;
  return (m ?? -1) + 1;
}

function requireRow(db: Db, rowId: number) {
  if (!db.select({ id: planRows.id }).from(planRows).where(eq(planRows.id, rowId)).get()) throw new HttpError(404, 'That row no longer exists');
}

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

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

/** Adds the same recipe or text to one or more days in a row. */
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
  return entriesBetween(db, dates.reduce((a, b) => (a < b ? a : b)), dates.reduce((a, b) => (a > b ? a : b))).filter((e) => ids.includes(e.id));
}

/** One entry as the plan shows it. */
function entryById(db: Db, id: number): PlanEntry {
  const row = db.select({ date: planEntries.date }).from(planEntries).where(eq(planEntries.id, id)).get();
  if (!row) throw new HttpError(404, 'That entry was already removed');
  return entriesBetween(db, row.date, row.date).find((e) => e.id === id)!;
}

export function planRoutes() {
  const app = new Hono<AppEnv>();
  app.use(requireMember);

  app.get('/', (c) => {
    const { from, to } = checkRange(c.req.query('from'), c.req.query('to'));
    return c.json(planView(c.var.db, from, to));
  });

  // ---- Shopping list ----

  app.get('/shopping', (c) => {
    const { from, to } = checkRange(c.req.query('from'), c.req.query('to'));
    return c.json(shoppingList(c.var.db, from, to));
  });

  app.get('/sprout', (c) => {
    const { sprout } = c.var.config;
    return c.json({ url: sprout && new URL(sprout.url).origin });
  });

  // A person sends it, never an agent: it leaves this site.
  app.post('/sprout', humanOnly, async (c) => c.json(await sendToSprout(c.var.db, c.var.config.sprout, await parseBody(c, SendToSprout))));

  app.put('/staples', humanOnly, async (c) => {
    const { name, staple } = await parseBody(c, StapleInput);
    return c.json({ staples: setStaple(c.var.db, name, staple) });
  });

  // ---- Entries ----

  app.post('/entries', async (c) => {
    const input = await parseBody(c, AddEntries);
    return c.json(addEntries(c.var.db, input, c.var.user!.id), 201);
  });

  /** Change what the meal is (recipe, place or text); it stays in its cell. */
  app.put('/entries/:id{[0-9]+}', async (c) => {
    const input = await parseBody(c, EditEntry);
    const db = c.var.db;
    const id = Number(c.req.param('id'));
    db.transaction((tx) => {
      if (!tx.select({ id: planEntries.id }).from(planEntries).where(eq(planEntries.id, id)).get()) throw new HttpError(404, 'That entry was already removed');
      tx.update(planEntries).set(resolveContent(tx, input, c.var.user!.id)).where(eq(planEntries.id, id)).run();
    });
    return c.json(entryById(db, id));
  });

  /** Undo a removal: put the meal back where it was. */
  app.post('/entries/restore', async (c) => {
    const input = await parseBody(c, RestoreEntry);
    const db = c.var.db;
    requireRow(db, input.rowId);
    const recipeId =
      input.recipeId !== null && db.select({ id: recipes.id }).from(recipes).where(and(eq(recipes.id, input.recipeId), isNull(recipes.deletedAt))).get() ? input.recipeId : null;
    const placeId = input.placeId !== null && db.select({ id: places.id }).from(places).where(eq(places.id, input.placeId)).get() ? input.placeId : null;
    const { id } = db
      .insert(planEntries)
      .values({ date: input.date, rowId: input.rowId, position: input.position, recipeId, placeId, label: input.label, createdBy: c.var.user!.id, createdAt: Date.now() })
      .returning({ id: planEntries.id })
      .get();
    return c.json(entryById(db, id), 201);
  });

  app.patch('/entries/:id{[0-9]+}', async (c) => {
    const { date, rowId, copy, position: at } = await parseBody(c, MoveEntry);
    const db = c.var.db;
    const entry = db.select().from(planEntries).where(eq(planEntries.id, Number(c.req.param('id')))).get();
    if (!entry) throw new HttpError(404, 'That entry was already removed');
    requireRow(db, rowId);
    const position = at ?? nextPosition(db, date, rowId);
    if (copy) {
      const { id } = db
        .insert(planEntries)
        .values({ date, rowId, recipeId: entry.recipeId, placeId: entry.placeId, label: entry.label, position, createdBy: c.var.user!.id, createdAt: Date.now() })
        .returning({ id: planEntries.id })
        .get();
      return c.json({ ok: true, id });
    }
    db.update(planEntries).set({ date, rowId, position }).where(eq(planEntries.id, entry.id)).run();
    return c.json({ ok: true, id: entry.id });
  });

  app.put('/entries/:id{[0-9]+}/eating-out', async (c) => {
    const { eatingOut } = await parseBody(c, MarkEatingOut);
    const db = c.var.db;
    const entry = db.select().from(planEntries).where(eq(planEntries.id, Number(c.req.param('id')))).get();
    if (!entry) throw new HttpError(404, 'That entry was already removed');
    // A recipe in the Trash shows as plain text, so it can be marked like any other text.
    const liveRecipe =
      entry.recipeId !== null && !!db.select({ id: recipes.id }).from(recipes).where(and(eq(recipes.id, entry.recipeId), isNull(recipes.deletedAt))).get();
    if (eatingOut && liveRecipe) throw new HttpError(400, 'A recipe is cooked at home. Add the restaurant as text instead.');
    db.transaction((tx) => {
      if (eatingOut) {
        if (entry.placeId !== null) return;
        const place = findOrCreatePlace(tx, entry.label, c.var.user!.id);
        // Now a restaurant: drop the link to the trashed recipe, so restoring it later does not undo this.
        tx.update(planEntries).set({ recipeId: null, placeId: place.id, label: place.name }).where(eq(planEntries.id, entry.id)).run();
      } else if (entry.placeId !== null) {
        // Back to plain text, under the place's current name.
        const name = tx.select({ name: places.name }).from(places).where(eq(places.id, entry.placeId)).get()?.name ?? entry.label;
        tx.update(planEntries).set({ placeId: null, label: name }).where(eq(planEntries.id, entry.id)).run();
      }
    });
    return c.json({ ok: true });
  });

  app.delete('/entries/:id{[0-9]+}', humanOnly, (c) => {
    // Removing something already gone is fine (two people tidying up at once).
    c.var.db.delete(planEntries).where(eq(planEntries.id, Number(c.req.param('id')))).run();
    return c.json({ ok: true });
  });

  app.post('/copy-week', async (c) => {
    const { from, to } = await parseBody(c, CopyWeek);
    const shift = (toTime(to) - toTime(from)) / 86_400_000;
    // Checked and copied in one transaction, so two copies at once cannot both land.
    const source = c.var.db.transaction((tx) => {
      if (entriesBetween(tx, to, addDays(to, 6)).length) {
        throw new HttpError(409, 'This week already has meals planned. Clear it first, or add to it by hand.');
      }
      const source = tx.select().from(planEntries).where(and(gte(planEntries.date, from), lte(planEntries.date, addDays(from, 6)))).all();
      if (!source.length) throw new HttpError(400, 'That week has nothing to copy');
      for (const e of source) {
        tx.insert(planEntries)
          .values({ date: addDays(e.date, shift), rowId: e.rowId, recipeId: e.recipeId, placeId: e.placeId, label: e.label, position: e.position, createdBy: c.var.user!.id, createdAt: Date.now() })
          .run();
      }
      return source;
    });
    return c.json({ copied: source.length });
  });

  /** The last few different things planned, for one-tap repeats. */
  app.get('/recent', (c) => {
    const rows = c.var.db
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
    return c.json(out);
  });

  app.get('/history/:recipeId{[0-9]+}', (c) => {
    const asked = IsoDate.safeParse(c.req.query('today') ?? new Date().toISOString().slice(0, 10));
    if (!asked.success) throw new HttpError(400, 'Use today as YYYY-MM-DD');
    const today = asked.data;
    const from = addDays(today, -371);
    const to = addDays(today, 60);
    const days = c.var.db
      .select({ date: planEntries.date, row: planRows.name })
      .from(planEntries)
      .innerJoin(planRows, eq(planRows.id, planEntries.rowId))
      .where(and(eq(planEntries.recipeId, Number(c.req.param('recipeId'))), gte(planEntries.date, from), lte(planEntries.date, to)))
      .orderBy(asc(planEntries.date))
      .all();
    const body: RecipeHistory = { days };
    return c.json(body);
  });

  // ---- Rows ----

  app.post('/rows', async (c) => {
    const { name } = await parseBody(c, RowInput);
    const db = c.var.db;
    const position = (db.select({ m: max(planRows.position) }).from(planRows).get()?.m ?? -1) + 1;
    return c.json(db.insert(planRows).values({ name, position }).returning().get(), 201);
  });

  app.patch('/rows/:id{[0-9]+}', async (c) => {
    const { name } = await parseBody(c, RowInput);
    const changed = c.var.db.update(planRows).set({ name }).where(eq(planRows.id, Number(c.req.param('id')))).run().changes;
    if (!changed) throw new HttpError(404, 'That row no longer exists');
    return c.json({ ok: true });
  });

  app.put('/rows/order', async (c) => {
    const { ids } = await parseBody(c, RowOrder);
    const db = c.var.db;
    const existing = db.select({ id: planRows.id }).from(planRows).all().map((r) => r.id);
    if (ids.length !== existing.length || !existing.every((id) => ids.includes(id))) {
      throw new HttpError(409, 'The rows changed meanwhile. Reload and try again.');
    }
    db.transaction((tx) => ids.forEach((id, position) => tx.update(planRows).set({ position }).where(eq(planRows.id, id)).run()));
    return c.json({ ok: true });
  });

  app.delete('/rows/:id{[0-9]+}', humanOnly, (c) => {
    const db = c.var.db;
    if (db.select({ n: sql<number>`count(*)` }).from(planRows).get()!.n <= 1) throw new HttpError(400, 'Keep at least one row');
    const id = Number(c.req.param('id'));
    const rows = db.select().from(planRows).orderBy(asc(planRows.position), asc(planRows.id)).all();
    const at = rows.findIndex((r) => r.id === id);
    if (at < 0) throw new HttpError(404, 'That row no longer exists');
    db.transaction((tx) => {
      // Events sitting after this row move up to sit after the row above it (or the top of the day).
      tx.update(planEvents).set({ afterRowId: rows[at - 1]?.id ?? null }).where(eq(planEvents.afterRowId, id)).run();
      tx.delete(planRows).where(eq(planRows.id, id)).run();
    });
    return c.json({ ok: true });
  });

  // ---- Events ----

  const eventValues = (db: Db, e: ReturnType<typeof EventInput.parse>) => {
    if (e.afterRowId !== null) requireRow(db, e.afterRowId);
    return { name: e.name, fromDate: e.from, toDate: e.to, away: e.away, kind: e.kind, afterRowId: e.afterRowId, time: e.time, durationMin: e.durationMin, color: e.color };
  };

  app.post('/events', async (c) => {
    const e = await parseBody(c, EventInput);
    const db = c.var.db;
    const { id } = db
      .insert(planEvents)
      .values({ ...eventValues(db, e), createdBy: c.var.user!.id, createdAt: Date.now() })
      .returning({ id: planEvents.id })
      .get();
    const body: PlanEvent = db.select(EVENT_COLUMNS).from(planEvents).where(eq(planEvents.id, id)).get()!;
    return c.json(body, 201);
  });

  app.patch('/events/:id{[0-9]+}', async (c) => {
    const e = await parseBody(c, EventInput);
    const db = c.var.db;
    const changed = db.update(planEvents).set(eventValues(db, e)).where(eq(planEvents.id, Number(c.req.param('id')))).run().changes;
    if (!changed) throw new HttpError(404, 'That event no longer exists');
    return c.json({ ok: true });
  });

  /** Drag a between-meals event to another gap, on the same or another day. */
  app.put('/events/:id{[0-9]+}/position', async (c) => {
    const { date, afterRowId } = await parseBody(c, MoveEvent);
    const db = c.var.db;
    const event = db.select({ kind: planEvents.kind }).from(planEvents).where(eq(planEvents.id, Number(c.req.param('id')))).get();
    if (!event) throw new HttpError(404, 'That event no longer exists');
    if (event.kind !== 'between') throw new HttpError(400, 'Only between-meals events can be placed between rows');
    if (afterRowId !== null) requireRow(db, afterRowId);
    db.update(planEvents).set({ fromDate: date, toDate: date, afterRowId }).where(eq(planEvents.id, Number(c.req.param('id')))).run();
    return c.json({ ok: true });
  });

  app.delete('/events/:id{[0-9]+}', humanOnly, (c) => {
    c.var.db.delete(planEvents).where(eq(planEvents.id, Number(c.req.param('id')))).run();
    return c.json({ ok: true });
  });

  return app;
}

