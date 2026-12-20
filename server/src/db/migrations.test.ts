import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { openDb, type Db } from './index.js';
import { ingredientText } from '../recipes/service.js';

const MIGRATIONS = 'drizzle';
const dirs: string[] = [];
const tmp = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wecooked-migrate-'));
  dirs.push(dir);
  return dir;
};
afterAll(() => {
  for (const dir of dirs) fs.rmSync(dir, { recursive: true, force: true });
});

/** A copy of the migrations folder that stops after the given one, like an older release. */
function migrationsUpTo(tag: string): string {
  const dir = tmp();
  fs.cpSync(MIGRATIONS, dir, { recursive: true });
  const journalFile = path.join(dir, 'meta', '_journal.json');
  const journal = JSON.parse(fs.readFileSync(journalFile, 'utf8'));
  const last = journal.entries.findIndex((e: { tag: string }) => e.tag === tag);
  if (last < 0) throw new Error(`no migration ${tag}`);
  journal.entries = journal.entries.slice(0, last + 1);
  fs.writeFileSync(journalFile, JSON.stringify(journal));
  return dir;
}

const run = (db: Db, sql: string, ...params: unknown[]) => db.$client.prepare(sql).run(...params);
const all = (db: Db, sql: string, ...params: unknown[]) => db.$client.prepare(sql).all(...params) as Record<string, unknown>[];

/** A member, a recipe, a place, two plan rows, a meal at the place, a one-day event, a rated note and a key. */
function seed(db: Db) {
  const now = Date.now();
  run(db, "insert into users (id, username, username_key, password_hash, created_at) values (1, 'Issac', 'issac', 'x', ?)", now);
  run(db, "insert into recipes (id, title, servings, ingredients, steps, links, created_at, updated_at) values (1, 'Congee', 4, '[]', '[]', '[]', ?, ?)", now, now);
  run(db, "insert into places (id, name, name_key, created_at) values (1, 'Pizza Hut', 'pizzahut', ?)", now);
  run(db, "insert into plan_rows (id, name, position) values (1, 'Lunch', 0), (2, 'Dinner', 1)");
  run(db, "insert into plan_entries (id, date, row_id, label, place_id, position, created_at) values (1, '2026-11-16', 2, 'Pizza Hut', 1, 0, ?)", now);
  run(db, "insert into plan_entries (id, date, row_id, recipe_id, label, position, created_at) values (2, '2026-11-17', 2, 1, 'Congee', 0, ?)", now);
  run(db, "insert into plan_events (id, name, from_date, to_date, away, kind, after_row_id, created_at) values (1, 'Swim', '2026-11-16', '2026-11-16', 0, 'between', 1, ?)", now);
  run(db, "insert into comments (id, recipe_id, author_id, body, rating, created_at) values (1, 1, 1, 'Lovely', 5, ?)", now);
  run(db, "insert into api_keys (id, user_id, name, prefix, key_hash, scope, created_at) values (1, 1, 'Claude', 'wc_abcd', 'hash', 'write', ?)", now);
}

function expectRules(db: Db) {
  // Removing a place or a plan row clears the link instead of failing.
  run(db, 'delete from places where id = 1');
  expect(all(db, 'select place_id from plan_entries where id = 1')).toEqual([{ place_id: null }]);
  run(db, 'delete from plan_rows where id = 1');
  expect(all(db, 'select after_row_id from plan_events where id = 1')).toEqual([{ after_row_id: null }]);

  const now = Date.now();
  run(db, "insert into places (id, name, name_key, created_at) values (2, 'KFC', 'kfc', ?)", now);
  expect(() => run(db, "insert into plan_entries (date, row_id, recipe_id, place_id, label, position, created_at) values ('2026-11-18', 2, 1, 2, 'x', 0, ?)", now)).toThrow(/CHECK/);
  expect(() => run(db, "insert into comments (recipe_id, body, rating, created_at) values (1, 'x', 6, ?)", now)).toThrow(/CHECK/);
  expect(() => run(db, "insert into comments (recipe_id, body, rating, created_at) values (1, 'x', 0, ?)", now)).toThrow(/CHECK/);
  expect(() => run(db, "insert into api_keys (user_id, name, prefix, key_hash, scope, created_at) values (1, 'x', 'wc_x', 'h2', 'admin', ?)", now)).toThrow(/CHECK/);
  expect(() => run(db, "insert into plan_events (name, from_date, to_date, away, kind, created_at) values ('x', '2026-11-16', '2026-11-16', 0, 'weeks', ?)", now)).toThrow(/CHECK/);
  // Plain notes without hearts are still fine.
  run(db, "insert into comments (recipe_id, body, rating, created_at) values (1, 'x', null, ?)", now);

  const indexes = all(db, "select name from sqlite_master where type = 'index'").map((r) => r.name);
  expect(indexes).toEqual(expect.arrayContaining(['sessions_expires_idx', 'recipes_cover_photo_idx', 'api_keys_user_idx', 'reset_tokens_user_idx']));
  expect(all(db, 'pragma foreign_key_check')).toEqual([]);
  expect(all(db, 'pragma integrity_check')).toEqual([{ integrity_check: 'ok' }]);
}

describe('database rules', () => {
  it('are in place on a new database', () => {
    const db = openDb(':memory:', MIGRATIONS);
    seed(db);
    expectRules(db);
  });

  it('are added to an existing database without losing anything', () => {
    const file = path.join(tmp(), 'wecooked.db');
    const old = openDb(file, migrationsUpTo('0009_event_duration'));
    seed(old);
    const before = {
      entries: all(old, 'select * from plan_entries order by id'),
      events: all(old, 'select * from plan_events order by id'),
      comments: all(old, 'select * from comments order by id'),
      keys: all(old, 'select * from api_keys order by id'),
    };
    old.$client.close();

    const db = openDb(file, MIGRATIONS);
    expect(all(db, 'select * from plan_entries order by id')).toEqual(before.entries);
    expect(all(db, 'select * from plan_events order by id')).toEqual(before.events);
    expect(all(db, 'select * from comments order by id')).toEqual(before.comments);
    expect(all(db, 'select * from api_keys order by id')).toEqual(before.keys);
    expect(all(db, 'pragma foreign_keys')).toEqual([{ foreign_keys: 1 }]);
    expectRules(db);
    db.$client.close();
  });
});

describe('ingredient search text', () => {
  it('is filled in for recipes that existed before it', () => {
    const file = path.join(tmp(), 'wecooked.db');
    const old = openDb(file, migrationsUpTo('0010_integrity'));
    const now = Date.now();
    const ingredients = JSON.stringify([
      {
        name: '',
        items: [
          { quantity: 1, unit: '隻', name: '光雞', note: '約1.4公斤' },
          { quantity: null, unit: '適量', name: '鹽', note: '' },
        ],
      },
      { name: 'Sauce', items: [{ quantity: 2, unit: 'tbsp', name: 'Soy sauce', note: '' }] },
    ]);
    run(
      old,
      "insert into recipes (id, title, ingredients, steps, links, created_at, updated_at) values (1, '白切雞', ?, '[]', '[]', ?, ?), (2, 'Empty', '[]', '[]', '[]', ?, ?)",
      ingredients,
      now,
      now,
      now,
      now,
    );
    old.$client.close();

    const db = openDb(file, MIGRATIONS);
    expect(all(db, 'select id, ingredient_text from recipes order by id')).toEqual([
      { id: 1, ingredient_text: '光雞 約1.4公斤\n鹽\nSauce\nSoy sauce' },
      { id: 2, ingredient_text: '' },
    ]);
    // The same text the app writes on save, so the two can't drift apart.
    expect(all(db, 'select ingredient_text from recipes where id = 1')).toEqual([{ ingredient_text: ingredientText(JSON.parse(ingredients)) }]);
    db.$client.close();
  });
});
