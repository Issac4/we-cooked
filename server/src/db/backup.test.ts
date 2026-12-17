import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { backupDatabase } from './backup.js';
import { openDb } from './index.js';

function liveDb() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wecooked-backup-'));
  const file = path.join(dir, 'wecooked.db');
  const db = openDb(file, 'drizzle');
  db.$client.prepare("insert into plan_rows (name, position) values ('Dinner', 0)").run();
  return { dir, file, db };
}

describe('backupDatabase', () => {
  it('copies the database while it is open', async () => {
    const { dir, file, db } = liveDb();
    const out = path.join(dir, 'backups', 'copy.db');
    await backupDatabase(file, out);
    const copy = openDb(out, 'drizzle');
    expect(copy.$client.prepare('select name from plan_rows').all()).toEqual([{ name: 'Dinner' }]);
    copy.$client.close();
    db.$client.close();
  });

  it('refuses to write over the live database, however the path is written', async () => {
    const { dir, file, db } = liveDb();
    for (const out of [file, path.join(dir, '.', 'wecooked.db'), path.join(dir, 'x', '..', 'wecooked.db'), `${file}-wal`, `${file}-shm`]) {
      await expect(backupDatabase(file, out)).rejects.toThrow(/live database/);
    }
    expect(db.$client.prepare('select name from plan_rows').all()).toEqual([{ name: 'Dinner' }]);
    db.$client.close();
  });
});
