import { Hono } from 'hono';
import { MergePlace, PlaceInput } from '@wecooked/shared';
import type { AppEnv } from '../env.js';
import { humanOnly, parseBody, requireMember } from '../http.js';
import { createPlace, deletePlace, listPlaces, mergePlace, updatePlace } from '../places/service.js';

export function placeRoutes() {
  const app = new Hono<AppEnv>();
  app.use(requireMember);

  app.get('/', (c) => c.json(listPlaces(c.var.db)));

  app.post('/', async (c) => {
    const input = await parseBody(c, PlaceInput);
    return c.json(createPlace(c.var.db, input, c.var.user!.id), 201);
  });

  /** Rename or change the link. Every meal at this place, past and future, shows the new name. */
  app.patch('/:id{[0-9]+}', async (c) => {
    const input = await parseBody(c, PlaceInput);
    updatePlace(c.var.db, Number(c.req.param('id')), input);
    return c.json({ ok: true });
  });

  /** Move every meal from this place to another, then drop this one. */
  app.post('/:id{[0-9]+}/merge', humanOnly, async (c) => {
    const { into } = await parseBody(c, MergePlace);
    return c.json({ moved: mergePlace(c.var.db, Number(c.req.param('id')), into) });
  });

  app.delete('/:id{[0-9]+}', humanOnly, (c) => {
    deletePlace(c.var.db, Number(c.req.param('id')));
    return c.json({ ok: true });
  });

  return app;
}
