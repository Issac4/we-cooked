import { Hono } from 'hono';
import { randomToken } from '../auth/crypto.js';
import type { AppEnv } from '../env.js';
import { HttpError } from '../http.js';
import { setCoverPhoto, type Actor } from '../recipes/service.js';
import { discardUpload, photoBodyLimit, readPhotoField, saveImage } from '../routes/uploads.js';

const TTL_MS = 10 * 60 * 1000;

interface Drop {
  recipeId: number;
  actor: Actor;
  expiresAt: number;
}

/**
 * One-time upload links for AI agents: the agent asks for a link (via MCP) and
 * runs `curl -F file=@photo.jpg <link>`. The link sets that one recipe's photo,
 * works until it succeeds once, and expires after 10 minutes. In memory: a
 * restart simply cancels open links.
 */
const drops = new Map<string, Drop>();
/** Links with an upload in progress. */
const busy = new Set<string>();

export function createPhotoDrop(recipeId: number, actor: Actor): { token: string; expiresAt: number } {
  const now = Date.now();
  for (const [t, d] of drops) if (d.expiresAt <= now) drops.delete(t);
  const token = randomToken(24);
  const expiresAt = now + TTL_MS;
  drops.set(token, { recipeId, actor, expiresAt });
  return { token, expiresAt };
}

/** POST /api/photo-drop/:token (multipart, field "file"). The token is the only credential. */
export function photoDropRoutes() {
  const app = new Hono<AppEnv>();
  app.post('/:token', photoBodyLimit, async (c) => {
    const token = c.req.param('token');
    const drop = drops.get(token);
    if (!drop || drop.expiresAt <= Date.now()) {
      drops.delete(token);
      throw new HttpError(410, 'This upload link has expired or was already used. Ask for a new one.');
    }
    // One upload at a time per link, so two at once cannot both succeed. A
    // failed one (not a photo, too large) frees the link for another try.
    if (busy.has(token)) throw new HttpError(409, 'A photo is already being uploaded with this link.');
    busy.add(token);
    try {
      const { db, config } = c.var;
      const upload = await saveImage(db, config.dataDir, await readPhotoField(c), drop.actor.userId);
      try {
        setCoverPhoto(db, drop.recipeId, upload.id, drop.actor);
      } catch (err) {
        await discardUpload(db, config.dataDir, upload.id);
        throw err;
      }
      drops.delete(token);
      return c.json({ ok: true, message: 'Photo added to the recipe.', recipeId: drop.recipeId, width: upload.width, height: upload.height });
    } finally {
      busy.delete(token);
    }
  });
  return app;
}
