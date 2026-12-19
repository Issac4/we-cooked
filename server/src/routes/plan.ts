import { Hono } from 'hono';
import { AddEntries, CopyWeek, EditEntry, EventInput, MarkEatingOut, MoveEntry, MoveEvent, RestoreEntry, RowInput, RowOrder, StapleInput } from '@wecooked/shared';
import type { AppEnv } from '../env.js';
import { humanOnly, parseBody, requireMember } from '../http.js';
import { addEntries, copyWeek, editEntry, markEatingOut, moveEntry, removeEntry, restoreEntry } from '../plan/entries.js';
import { createEvent, moveEvent, removeEvent, updateEvent } from '../plan/events.js';
import { recentItems, recipeHistory } from '../plan/history.js';
import { addRow, deleteRow, renameRow, reorderRows } from '../plan/rows.js';
import { setStaple, shoppingList } from '../plan/shopping.js';
import { checkPlanRange, planView } from '../plan/view.js';

export function planRoutes() {
  const app = new Hono<AppEnv>();
  app.use(requireMember);
  const id = (value: string) => Number(value);

  app.get('/', (c) => {
    const { from, to } = checkPlanRange(c.req.query('from'), c.req.query('to'));
    return c.json(planView(c.var.db, from, to));
  });

  // ---- Shopping list ----

  app.get('/shopping', (c) => {
    const { from, to } = checkPlanRange(c.req.query('from'), c.req.query('to'));
    return c.json(shoppingList(c.var.db, from, to));
  });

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
    return c.json(editEntry(c.var.db, id(c.req.param('id')), input, c.var.user!.id));
  });

  /** Undo a removal: put the meal back where it was. */
  app.post('/entries/restore', async (c) => {
    const input = await parseBody(c, RestoreEntry);
    return c.json(restoreEntry(c.var.db, input, c.var.user!.id), 201);
  });

  app.patch('/entries/:id{[0-9]+}', async (c) => {
    const input = await parseBody(c, MoveEntry);
    return c.json({ ok: true, id: moveEntry(c.var.db, id(c.req.param('id')), input, c.var.user!.id) });
  });

  app.put('/entries/:id{[0-9]+}/eating-out', async (c) => {
    const { eatingOut } = await parseBody(c, MarkEatingOut);
    markEatingOut(c.var.db, id(c.req.param('id')), eatingOut, c.var.user!.id);
    return c.json({ ok: true });
  });

  app.delete('/entries/:id{[0-9]+}', humanOnly, (c) => {
    removeEntry(c.var.db, id(c.req.param('id')));
    return c.json({ ok: true });
  });

  app.post('/copy-week', async (c) => {
    const { from, to } = await parseBody(c, CopyWeek);
    return c.json({ copied: copyWeek(c.var.db, from, to, c.var.user!.id) });
  });

  /** The last few different things planned, for one-tap repeats. */
  app.get('/recent', (c) => c.json(recentItems(c.var.db)));

  app.get('/history/:recipeId{[0-9]+}', (c) => c.json(recipeHistory(c.var.db, id(c.req.param('recipeId')), c.req.query('today'))));

  // ---- Rows ----

  app.post('/rows', async (c) => {
    const { name } = await parseBody(c, RowInput);
    return c.json(addRow(c.var.db, name), 201);
  });

  app.patch('/rows/:id{[0-9]+}', async (c) => {
    const { name } = await parseBody(c, RowInput);
    renameRow(c.var.db, id(c.req.param('id')), name);
    return c.json({ ok: true });
  });

  app.put('/rows/order', async (c) => {
    const { ids } = await parseBody(c, RowOrder);
    reorderRows(c.var.db, ids);
    return c.json({ ok: true });
  });

  app.delete('/rows/:id{[0-9]+}', humanOnly, (c) => {
    deleteRow(c.var.db, id(c.req.param('id')));
    return c.json({ ok: true });
  });

  // ---- Events ----

  app.post('/events', async (c) => {
    const e = await parseBody(c, EventInput);
    return c.json(createEvent(c.var.db, e, c.var.user!.id), 201);
  });

  app.patch('/events/:id{[0-9]+}', async (c) => {
    const e = await parseBody(c, EventInput);
    updateEvent(c.var.db, id(c.req.param('id')), e);
    return c.json({ ok: true });
  });

  /** Drag a between-meals event to another gap, on the same or another day. */
  app.put('/events/:id{[0-9]+}/position', async (c) => {
    const input = await parseBody(c, MoveEvent);
    moveEvent(c.var.db, id(c.req.param('id')), input);
    return c.json({ ok: true });
  });

  app.delete('/events/:id{[0-9]+}', humanOnly, (c) => {
    removeEvent(c.var.db, id(c.req.param('id')));
    return c.json({ ok: true });
  });

  return app;
}
