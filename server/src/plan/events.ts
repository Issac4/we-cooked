import { and, asc, eq, gte, lte, sql } from 'drizzle-orm';
import type { z } from 'zod';
import type { EventInput, MoveEvent, PlanEvent } from '@wecooked/shared';
import type { Db } from '../db/index.js';
import { planEvents } from '../db/schema.js';
import { HttpError } from '../errors.js';
import { requireRow } from './rows.js';

type EventValues = z.output<typeof EventInput>;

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

/** Events touching any day between the two dates. */
export function eventsBetween(db: Db, from: string, to: string): PlanEvent[] {
  return db
    .select(EVENT_COLUMNS)
    .from(planEvents)
    .where(and(lte(planEvents.fromDate, to), gte(planEvents.toDate, from)))
    .orderBy(asc(planEvents.fromDate), asc(planEvents.id))
    .all();
}

function columnsOf(db: Db, e: EventValues) {
  if (e.afterRowId !== null) requireRow(db, e.afterRowId);
  return { name: e.name, fromDate: e.from, toDate: e.to, away: e.away, kind: e.kind, afterRowId: e.afterRowId, time: e.time, durationMin: e.durationMin, color: e.color };
}

export function createEvent(db: Db, e: EventValues, userId: number): PlanEvent {
  const { id } = db
    .insert(planEvents)
    .values({ ...columnsOf(db, e), createdBy: userId, createdAt: Date.now() })
    .returning({ id: planEvents.id })
    .get();
  return db.select(EVENT_COLUMNS).from(planEvents).where(eq(planEvents.id, id)).get()!;
}

export function updateEvent(db: Db, id: number, e: EventValues): void {
  if (!db.update(planEvents).set(columnsOf(db, e)).where(eq(planEvents.id, id)).run().changes) throw new HttpError(404, 'That event no longer exists');
}

/** Drag a between-meals event to another gap, on the same or another day. */
export function moveEvent(db: Db, id: number, { date, afterRowId }: z.output<typeof MoveEvent>): void {
  const event = db.select({ kind: planEvents.kind }).from(planEvents).where(eq(planEvents.id, id)).get();
  if (!event) throw new HttpError(404, 'That event no longer exists');
  if (event.kind !== 'between') throw new HttpError(400, 'Only between-meals events can be placed between rows');
  if (afterRowId !== null) requireRow(db, afterRowId);
  db.update(planEvents).set({ fromDate: date, toDate: date, afterRowId }).where(eq(planEvents.id, id)).run();
}

/** Removing one that is already gone is fine. */
export function removeEvent(db: Db, id: number): void {
  db.delete(planEvents).where(eq(planEvents.id, id)).run();
}
