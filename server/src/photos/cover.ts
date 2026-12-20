import type { Db } from '../db/index.js';
import { setCoverPhoto, type Actor } from '../recipes/service.js';
import { discardUpload } from '../uploads/service.js';

/**
 * Makes a photo that was just saved the recipe's cover. If that fails (the
 * recipe went to the Trash in the meantime), the photo is removed again
 * instead of being left behind.
 */
export async function useAsCover(db: Db, dataDir: string, recipeId: number, uploadId: string, actor: Actor): Promise<void> {
  try {
    setCoverPhoto(db, recipeId, uploadId, actor);
  } catch (err) {
    await discardUpload(db, dataDir, uploadId);
    throw err;
  }
}
