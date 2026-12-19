import { Hono } from 'hono';
import { CommentInput } from '@wecooked/shared';
import { addComment, deleteComment, editComment, listComments } from '../comments/service.js';
import type { AppEnv } from '../env.js';
import { humanOnly, parseBody, requireMember } from '../http.js';

/** Mounted under /api/recipes/:id/comments. */
export function recipeCommentRoutes() {
  const app = new Hono<AppEnv>();
  app.get('/', (c) => c.json(listComments(c.var.db, Number(c.req.param('id')), c.var.user?.id ?? null)));
  app.post('/', requireMember, async (c) => {
    const input = await parseBody(c, CommentInput);
    return c.json(addComment(c.var.db, Number(c.req.param('id')), c.var.user!.id, input), 201);
  });
  return app;
}

/** Mounted under /api/comments. */
export function commentRoutes() {
  const app = new Hono<AppEnv>();
  app.use(requireMember);

  app.patch('/:id{[0-9]+}', async (c) => {
    const input = await parseBody(c, CommentInput);
    return c.json(editComment(c.var.db, Number(c.req.param('id')), c.var.user!.id, input));
  });

  app.delete('/:id{[0-9]+}', humanOnly, (c) => {
    deleteComment(c.var.db, Number(c.req.param('id')), c.var.user!.id);
    return c.json({ ok: true });
  });

  return app;
}
