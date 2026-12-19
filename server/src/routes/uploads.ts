import fs from 'node:fs/promises';
import path from 'node:path';
import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import type { AppEnv } from '../env.js';
import { HttpError, requireMember } from '../http.js';
import { MAX_UPLOAD_BYTES, saveImage, uploadsDir } from '../uploads/service.js';

const FILE_NAME = /^([A-Za-z0-9_-]{8,64})(-thumb)?\.webp$/;

/** Reads the "file" field of a multipart upload, within the size limit. */
export const photoBodyLimit = bodyLimit({
  maxSize: MAX_UPLOAD_BYTES + 64 * 1024,
  onError: () => {
    throw new HttpError(400, 'That photo is too large. The limit is 15 MB.');
  },
});

export async function readPhotoField(c: Context): Promise<Buffer> {
  const body = await c.req.parseBody();
  const file = body.file;
  if (!(file instanceof File)) throw new HttpError(400, 'Send the photo as a multipart field named "file"');
  if (file.size > MAX_UPLOAD_BYTES) throw new HttpError(400, 'That photo is too large. The limit is 15 MB.');
  return Buffer.from(await file.arrayBuffer());
}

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
