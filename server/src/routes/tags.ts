import { Hono } from 'hono';
import { RenameInput, TagGroupInput, TagInput } from '@wecooked/shared';
import type { AppEnv } from '../env.js';
import { humanOnly, parseBody, requireMember } from '../http.js';
import { createGroup, createTag, deleteGroup, deleteTag, listTagGroups, renameGroup, renameTag } from '../tags/service.js';

export function tagRoutes() {
  const app = new Hono<AppEnv>();

  app.get('/', (c) => c.json(listTagGroups(c.var.db)));

  app.post('/groups', requireMember, async (c) => {
    const { name } = await parseBody(c, TagGroupInput);
    return c.json(createGroup(c.var.db, name), 201);
  });

  app.patch('/groups/:id{[0-9]+}', requireMember, async (c) => {
    const { name } = await parseBody(c, RenameInput);
    renameGroup(c.var.db, Number(c.req.param('id')), name);
    return c.json({ ok: true });
  });

  app.delete('/groups/:id{[0-9]+}', humanOnly, (c) => {
    deleteGroup(c.var.db, Number(c.req.param('id')));
    return c.json({ ok: true });
  });

  app.post('/', requireMember, async (c) => {
    const { groupId, name } = await parseBody(c, TagInput);
    return c.json(createTag(c.var.db, groupId, name), 201);
  });

  app.patch('/:id{[0-9]+}', requireMember, async (c) => {
    const { name } = await parseBody(c, RenameInput);
    renameTag(c.var.db, Number(c.req.param('id')), name);
    return c.json({ ok: true });
  });

  app.delete('/:id{[0-9]+}', humanOnly, (c) => {
    deleteTag(c.var.db, Number(c.req.param('id')));
    return c.json({ ok: true });
  });

  return app;
}
