import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { backupDatabase } from './backup.js';
import { openDb } from './index.js';

const dirs: string[] = [];
afterAll(() => {
  for (const dir of dirs) fs.rmSync(dir, { recursive: true, force: true });
});

function liveDb() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wecooked-backup-'));
  dirs.push(dir);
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

  it('refuses a link that leads to the live database or its side files', async () => {
    const { dir, file, db } = liveDb();
    db.$client.prepare('select 1').get(); // WAL mode: the -wal and -shm files exist now
    const links = path.join(dir, 'links');
    fs.mkdirSync(links);
    const cases: Array<[string, string, 'symlink' | 'link']> = [
      ['to-db.db', file, 'symlink'],
      ['to-wal.db', `${file}-wal`, 'symlink'],
      ['hard.db', file, 'link'],
    ];
    for (const [name, target, kind] of cases) {
      const out = path.join(links, name);
      fs[`${kind}Sync`](target, out);
      await expect(backupDatabase(file, out)).rejects.toThrow(/live database/);
    }
    // A link to the database folder, and the database named through a link.
    fs.symlinkSync(dir, path.join(links, 'folder'));
    await expect(backupDatabase(file, path.join(links, 'folder', 'wecooked.db'))).rejects.toThrow(/live database/);
    await expect(backupDatabase(path.join(links, 'to-db.db'), file)).rejects.toThrow(/live database/);
    expect(db.$client.prepare('select name from plan_rows').all()).toEqual([{ name: 'Dinner' }]);
    db.$client.close();
  });

  it("still writes over yesterday's backup", async () => {
    const { dir, file, db } = liveDb();
    const out = path.join(dir, 'copy.db');
    await backupDatabase(file, out);
    db.$client.prepare("insert into plan_rows (name, position) values ('Lunch', 1)").run();
    await backupDatabase(file, out);
    const copy = openDb(out, 'drizzle');
    expect(copy.$client.prepare('select name from plan_rows order by position').all()).toEqual([{ name: 'Dinner' }, { name: 'Lunch' }]);
    copy.$client.close();
    db.$client.close();
  });
});
