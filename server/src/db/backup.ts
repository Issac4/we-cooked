import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';

/** The absolute path with links in the folder resolved, so two spellings of one file compare equal. */
function realPath(file: string): string {
  const abs = path.resolve(file);
  try {
    return path.join(fs.realpathSync(path.dirname(abs)), path.basename(abs));
  } catch {
    return abs;
  }
}

/**
 * Copies the database with SQLite's online backup, which is safe while the app
 * is running. Refuses to write over the database itself or its side files.
 */
export async function backupDatabase(dbFile: string, out: string): Promise<void> {
  const live = realPath(dbFile);
  const target = realPath(out);
  if ([live, `${live}-wal`, `${live}-shm`, `${live}-journal`].includes(target)) {
    throw new Error(`${out} is the live database. Pick another file for the backup.`);
  }
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const db = new Database(dbFile, { readonly: true, fileMustExist: true });
  try {
    await db.backup(target);
  } finally {
    db.close();
  }
}
