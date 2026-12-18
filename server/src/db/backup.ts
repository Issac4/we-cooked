import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';

/**
 * The file's real path, with every link resolved (the file itself too, if it
 * exists), so two ways of naming one file compare equal.
 */
function realPath(file: string): string {
  const abs = path.resolve(file);
  try {
    return fs.realpathSync(abs);
  } catch {
    try {
      return path.join(fs.realpathSync(path.dirname(abs)), path.basename(abs));
    } catch {
      return abs;
    }
  }
}

/** Device and inode, which also tell when two names are hard links to one file. */
function fileId(file: string): string | null {
  try {
    const s = fs.statSync(file);
    return `${s.dev}:${s.ino}`;
  } catch {
    return null;
  }
}

/**
 * Copies the database with SQLite's online backup, which is safe while the app
 * is running. Refuses to write over the database itself or its side files,
 * however they are named (another spelling, a link, a hard link).
 */
export async function backupDatabase(dbFile: string, out: string): Promise<void> {
  const live = realPath(dbFile);
  const target = realPath(out);
  const liveFiles = [live, `${live}-wal`, `${live}-shm`, `${live}-journal`];
  const targetId = fileId(target);
  const liveIds = liveFiles.map(fileId).filter((id) => id !== null);
  if (liveFiles.includes(target) || (targetId !== null && liveIds.includes(targetId))) {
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
