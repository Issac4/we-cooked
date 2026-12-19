import { Hono } from 'hono';
import { CollectionInput, CollectionRecipesInput } from '@wecooked/shared';
import {
  addToCollection,
  createCollection,
  deleteCollection,
  getCollection,
  listCollections,
  removeFromCollection,
  updateCollection,
} from '../collections/service.js';
import type { AppEnv } from '../env.js';
import { humanOnly, parseBody, requireMember } from '../http.js';

export function collectionRoutes() {
  const app = new Hono<AppEnv>();

  app.get('/', (c) => c.json(listCollections(c.var.db)));
  app.get('/:id{[0-9]+}', (c) => c.json(getCollection(c.var.db, Number(c.req.param('id')))));

  app.post('/', requireMember, async (c) => {
    const input = await parseBody(c, CollectionInput);
    return c.json(createCollection(c.var.db, input, c.var.user!.id), 201);
  });

  app.patch('/:id{[0-9]+}', requireMember, async (c) => {
    const input = await parseBody(c, CollectionInput);
    return c.json(updateCollection(c.var.db, Number(c.req.param('id')), input));
  });

  /** Deletes the collection only; its recipes stay. */
  app.delete('/:id{[0-9]+}', humanOnly, (c) => {
    deleteCollection(c.var.db, Number(c.req.param('id')));
    return c.json({ ok: true });
  });

  app.post('/:id{[0-9]+}/recipes', requireMember, async (c) => {
    const { recipeIds } = await parseBody(c, CollectionRecipesInput);
    return c.json({ added: addToCollection(c.var.db, Number(c.req.param('id')), recipeIds) });
  });

  app.delete('/:id{[0-9]+}/recipes/:recipeId{[0-9]+}', humanOnly, (c) => {
    removeFromCollection(c.var.db, Number(c.req.param('id')), Number(c.req.param('recipeId')));
    return c.json({ ok: true });
  });

  return app;
}
