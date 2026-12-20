import { randomToken } from '../auth/crypto.js';
import { HttpError } from '../errors.js';
import type { Actor } from '../recipes/service.js';

const TTL_MS = 10 * 60 * 1000;

export interface PhotoDrop {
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
const drops = new Map<string, PhotoDrop>();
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

/**
 * Runs an upload with this link. One at a time per link, so two at once cannot
 * both succeed; the link is used up only if the upload succeeds, so a failed
 * one (not a photo, too large) can be tried again.
 */
export async function usePhotoDrop<T>(token: string, upload: (drop: PhotoDrop) => Promise<T>): Promise<T> {
  const drop = drops.get(token);
  if (!drop || drop.expiresAt <= Date.now()) {
    drops.delete(token);
    throw new HttpError(410, 'This upload link has expired or was already used. Ask for a new one.');
  }
  if (busy.has(token)) throw new HttpError(409, 'A photo is already being uploaded with this link.');
  busy.add(token);
  try {
    const result = await upload(drop);
    drops.delete(token);
    return result;
  } finally {
    busy.delete(token);
  }
}
