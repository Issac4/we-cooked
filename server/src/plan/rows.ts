import { asc, eq, max, sql } from 'drizzle-orm';
import type { PlanRow } from '@wecooked/shared';
import type { Db, Tx } from '../db/index.js';
import { planEvents, planRows, settings } from '../db/schema.js';
import { HttpError } from '../errors.js';

/** Breakfast, Lunch and Dinner, once, on a brand-new database. */
export function seedDefaultRows(db: Db): void {
  if (db.select().from(settings).where(eq(settings.key, 'seeded_rows')).get()) return;
  db.transaction((tx) => {
    ['Breakfast', 'Lunch', 'Dinner'].forEach((name, position) => tx.insert(planRows).values({ name, position }).run());
    tx.insert(settings).values({ key: 'seeded_rows', value: true }).run();
  });
}

export function rowsInOrder(db: Db | Tx): PlanRow[] {
  return db.select().from(planRows).orderBy(asc(planRows.position), asc(planRows.id)).all();
}

export function requireRow(db: Db | Tx, rowId: number): void {
  if (!db.select({ id: planRows.id }).from(planRows).where(eq(planRows.id, rowId)).get()) throw new HttpError(404, 'That row no longer exists');
}

/** The row with this name, case ignored ("dinner" finds "Dinner"). */
export function findRowByName(db: Db, name: string): PlanRow | undefined {
  const wanted = name.trim().toLowerCase();
  return rowsInOrder(db).find((r) => r.name.toLowerCase() === wanted);
}

export function addRow(db: Db, name: string): PlanRow {
  const position =
    (db
      .select({ m: max(planRows.position) })
      .from(planRows)
      .get()?.m ?? -1) + 1;
  return db.insert(planRows).values({ name, position }).returning().get();
}

export function renameRow(db: Db, id: number, name: string): void {
  if (!db.update(planRows).set({ name }).where(eq(planRows.id, id)).run().changes) throw new HttpError(404, 'That row no longer exists');
}

/** Puts the rows in this order; the list must name every row exactly once. */
export function reorderRows(db: Db, ids: number[]): void {
  const existing = db
    .select({ id: planRows.id })
    .from(planRows)
    .all()
    .map((r) => r.id);
  if (ids.length !== existing.length || !existing.every((id) => ids.includes(id))) {
    throw new HttpError(409, 'The rows changed meanwhile. Reload and try again.');
  }
  db.transaction((tx) => ids.forEach((id, position) => tx.update(planRows).set({ position }).where(eq(planRows.id, id)).run()));
}

/** Removes a row (keeping at least one); events after it move up to sit after the row above (or the top of the day). */
export function deleteRow(db: Db, id: number): void {
  if (
    db
      .select({ n: sql<number>`count(*)` })
      .from(planRows)
      .get()!.n <= 1
  )
    throw new HttpError(400, 'Keep at least one row');
  const rows = rowsInOrder(db);
  const at = rows.findIndex((r) => r.id === id);
  if (at < 0) throw new HttpError(404, 'That row no longer exists');
  db.transaction((tx) => {
    tx.update(planEvents)
      .set({ afterRowId: rows[at - 1]?.id ?? null })
      .where(eq(planEvents.afterRowId, id))
      .run();
    tx.delete(planRows).where(eq(planRows.id, id)).run();
  });
}
