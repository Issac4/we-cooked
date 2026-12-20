import fs from 'node:fs/promises';
import path from 'node:path';
import { and, eq, isNull, lt, notExists, sql } from 'drizzle-orm';
import sharp from 'sharp';
import type { Upload } from '@wecooked/shared';
import { randomToken } from '../auth/crypto.js';
import type { Db } from '../db/index.js';
import { recipes, uploads } from '../db/schema.js';
import { HttpError } from '../errors.js';

export const MAX_UPLOAD_BYTES = 15 * 1024 * 1024;
const FULL_SIZE = 1600;
const THUMB_SIZE = 640;
const ACCEPTED = new Set(['jpeg', 'png', 'webp', 'gif', 'avif', 'heif', 'tiff']);

export function uploadsDir(dataDir: string): string {
  return path.join(dataDir, 'uploads');
}

/**
 * Checks that the bytes are a real photo, then stores a 1600px WebP and a 640px
 * thumbnail with the camera orientation applied and all metadata (GPS, camera)
 * dropped. Used by the website upload, photo links and agent uploads alike.
 */
export async function saveImage(db: Db, dataDir: string, input: Buffer, userId: number): Promise<Upload> {
  if (input.length > MAX_UPLOAD_BYTES) throw new HttpError(400, 'That photo is too large. The limit is 15 MB.');
  let format: string | undefined;
  try {
    format = (await sharp(input).metadata()).format;
  } catch {
    format = undefined;
  }
  if (!format || !ACCEPTED.has(format)) {
    throw new HttpError(400, 'That file is not a photo we can read. Use JPEG, PNG, WebP or HEIC.');
  }

  const id = randomToken(12);
  const dir = uploadsDir(dataDir);
  await fs.mkdir(dir, { recursive: true });
  const full = await sharp(input).rotate().resize({ width: FULL_SIZE, height: FULL_SIZE, fit: 'inside', withoutEnlargement: true }).webp({ quality: 80 }).toBuffer({ resolveWithObject: true });
  // From the 1600px copy, so the (up to 15 MB) original is decoded only once.
  const thumb = await sharp(full.data).resize({ width: THUMB_SIZE, height: THUMB_SIZE, fit: 'inside', withoutEnlargement: true }).webp({ quality: 75 }).toBuffer();
  try {
    await fs.writeFile(path.join(dir, `${id}.webp`), full.data);
    await fs.writeFile(path.join(dir, `${id}-thumb.webp`), thumb);
    db.insert(uploads)
      .values({ id, width: full.info.width, height: full.info.height, bytes: full.data.length + thumb.length, createdBy: userId, createdAt: Date.now() })
      .run();
  } catch (err) {
    // Nothing points at these files without the row, so nothing would ever remove them.
    await removePhotoFiles(dataDir, id);
    throw err;
  }
  return { id, width: full.info.width, height: full.info.height };
}

async function removePhotoFiles(dataDir: string, id: string): Promise<void> {
  const dir = uploadsDir(dataDir);
  await fs.rm(path.join(dir, `${id}.webp`), { force: true });
  await fs.rm(path.join(dir, `${id}-thumb.webp`), { force: true });
}

/**
 * Removes a photo unless a recipe uses it (checked in the same statement, so a
 * recipe saved a moment earlier keeps its photo). True if it was removed.
 */
export async function discardUpload(db: Db, dataDir: string, id: string): Promise<boolean> {
  const removed = db
    .delete(uploads)
    .where(
      and(
        eq(uploads.id, id),
        notExists(
          db
            .select({ n: sql`1` })
            .from(recipes)
            .where(eq(recipes.coverPhoto, id)),
        ),
      ),
    )
    .run().changes;
  if (removed) await removePhotoFiles(dataDir, id);
  return removed > 0;
}

/** Deletes photos that no recipe uses, a day after upload (abandoned forms, replaced covers). */
export async function cleanOrphanUploads(db: Db, dataDir: string, olderThanMs = 24 * 60 * 60 * 1000): Promise<number> {
  const cutoff = Date.now() - olderThanMs;
  const orphans = db
    .select({ id: uploads.id })
    .from(uploads)
    .leftJoin(recipes, eq(recipes.coverPhoto, uploads.id))
    .where(and(isNull(recipes.id), lt(uploads.createdAt, cutoff)))
    .all();
  let removed = 0;
  // Checked again for each photo: a recipe may have started using it since the list was made.
  for (const { id } of orphans) if (await discardUpload(db, dataDir, id)) removed++;
  return removed;
}
