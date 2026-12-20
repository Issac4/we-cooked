import fs from 'node:fs/promises';
import path from 'node:path';
import { Hono } from 'hono';
import type { AppEnv } from '../env.js';
import { photoBodyLimit, readPhotoField, requireMember } from '../http.js';
import { saveImage, uploadsDir } from '../uploads/service.js';

const FILE_NAME = /^([A-Za-z0-9_-]{8,64})(-thumb)?\.webp$/;

/** POST /api/uploads (multipart, field "file"). */
export function uploadRoutes() {
  const app = new Hono<AppEnv>();
  app.post('/', requireMember, photoBodyLimit, async (c) => {
    const upload = await saveImage(c.var.db, c.var.config.dataDir, await readPhotoField(c), c.var.user!.id);
    return c.json(upload, 201);
  });
  return app;
}

/** GET /uploads/:file, served with a long cache because names never change. */
export function servePhotos(dataDir: string) {
  const app = new Hono();
  app.get('/:file', async (c) => {
    const name = c.req.param('file');
    if (!FILE_NAME.test(name)) return c.notFound();
    try {
      const data = await fs.readFile(path.join(uploadsDir(dataDir), name));
      return c.body(data, 200, {
        'Content-Type': 'image/webp',
        'Cache-Control': 'public, max-age=31536000, immutable',
      });
    } catch {
      return c.notFound();
    }
  });
  return app;
}
