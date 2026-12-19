import { Hono } from 'hono';
import type { AppEnv } from '../env.js';
import { photoBodyLimit, readPhotoField } from '../http.js';
import { useAsCover } from '../photos/cover.js';
import { usePhotoDrop } from '../photos/photo-drop.js';
import { saveImage } from '../uploads/service.js';

/** POST /api/photo-drop/:token (multipart, field "file"). The token is the only credential. */
export function photoDropRoutes() {
  const app = new Hono<AppEnv>();
  app.post('/:token', photoBodyLimit, async (c) => {
    const { db, config } = c.var;
    const added = await usePhotoDrop(c.req.param('token'), async (drop) => {
      const upload = await saveImage(db, config.dataDir, await readPhotoField(c), drop.actor.userId);
      await useAsCover(db, config.dataDir, drop.recipeId, upload.id, drop.actor);
      return { recipeId: drop.recipeId, width: upload.width, height: upload.height };
    });
    return c.json({ ok: true, message: 'Photo added to the recipe.', ...added });
  });
  return app;
}
