import { Hono } from 'hono';
import type { AppEnv } from '../env.js';
import { useAsCover } from '../photos/cover.js';
import { usePhotoDrop } from '../photos/photo-drop.js';
import { saveImage } from '../uploads/service.js';
import { photoBodyLimit, readPhotoField } from './uploads.js';

/** POST /api/photo-drop/:token (multipart, field "file"). The token is the only credential. */
export function photoDropRoutes() {
  const app = new Hono<AppEnv>();
  app.post('/:token', photoBodyLimit, (c) =>
    usePhotoDrop(c.req.param('token'), async (drop) => {
      const { db, config } = c.var;
      const upload = await saveImage(db, config.dataDir, await readPhotoField(c), drop.actor.userId);
      await useAsCover(db, config.dataDir, drop.recipeId, upload.id, drop.actor);
      return c.json({ ok: true, message: 'Photo added to the recipe.', recipeId: drop.recipeId, width: upload.width, height: upload.height });
    }),
  );
  return app;
}
