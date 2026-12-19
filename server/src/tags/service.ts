import { and, asc, eq, max, ne, sql } from 'drizzle-orm';
import { normalizeKey, type Tag, type TagGroup } from '@wecooked/shared';
import type { Db } from '../db/index.js';
import { settings, tagGroups, tags } from '../db/schema.js';
import { HttpError } from '../errors.js';

const DEFAULT_GROUPS: Array<[string, string[]]> = [
  [
    'Protein',
    ['Beef', 'Cheese', 'Chicken', 'Clam', 'Crab', 'Duck', 'Egg', 'Fish', 'Lamb', 'Lobster', 'Milk', 'Mushrooms', 'Mussel', 'Oyster', 'Pork', 'Scallop', 'Seafood', 'Shrimp', 'Tofu', 'Vegetarian'],
  ],
  ['Meal', ['Appetizer', 'Beverage', 'Breakfast', 'Brunch', 'Dessert', 'Dinner', 'Lunch', 'Snack', 'Soup']],
  ['Cuisine', ['Cantonese', 'Chinese', 'Japanese', 'Korean', 'Southeast Asian', 'Western']],
];

/** Creates the starter filter groups once, on a brand-new database. */
export function seedDefaultTags(db: Db): void {
  if (db.select().from(settings).where(eq(settings.key, 'seeded_tags')).get()) return;
  db.transaction((tx) => {
    DEFAULT_GROUPS.forEach(([group, names], gi) => {
      const g = tx
        .insert(tagGroups)
        .values({ name: group, nameKey: normalizeKey(group), position: gi })
        .returning()
        .get();
      names.forEach((name, ti) => {
        tx.insert(tags)
          .values({ groupId: g.id, name, nameKey: normalizeKey(name), position: ti })
          .run();
      });
    });
    tx.insert(settings).values({ key: 'seeded_tags', value: true }).run();
  });
}

export function listTagGroups(db: Db): TagGroup[] {
  const groups = db.select().from(tagGroups).orderBy(asc(tagGroups.position), asc(tagGroups.id)).all();
  // Tags are always A→Z (case-insensitive), so new ones land in the right place.
  const all = db
    .select()
    .from(tags)
    .orderBy(sql`${tags.name} collate nocase`, asc(tags.id))
    .all();
  return groups.map((g) => ({
    id: g.id,
    name: g.name,
    tags: all.filter((t) => t.groupId === g.id).map((t) => ({ id: t.id, groupId: t.groupId, name: t.name })),
  }));
}

// ---- Groups ----

function refuseDuplicateGroup(db: Db, name: string, exceptId: number | null): void {
  const sameName = eq(tagGroups.nameKey, normalizeKey(name));
  if (
    db
      .select({ id: tagGroups.id })
      .from(tagGroups)
      .where(exceptId === null ? sameName : and(sameName, ne(tagGroups.id, exceptId)))
      .get()
  ) {
    throw new HttpError(409, 'There is already a group with that name', { name: 'Already exists' });
  }
}

export function groupExists(db: Db, id: number): boolean {
  return !!db.select({ id: tagGroups.id }).from(tagGroups).where(eq(tagGroups.id, id)).get();
}

export function createGroup(db: Db, name: string): TagGroup {
  refuseDuplicateGroup(db, name, null);
  const position =
    (db
      .select({ m: max(tagGroups.position) })
      .from(tagGroups)
      .get()?.m ?? -1) + 1;
  const g = db
    .insert(tagGroups)
    .values({ name, nameKey: normalizeKey(name), position })
    .returning()
    .get();
  return { id: g.id, name: g.name, tags: [] };
}

export function renameGroup(db: Db, id: number, name: string): void {
  refuseDuplicateGroup(db, name, id);
  const changed = db
    .update(tagGroups)
    .set({ name, nameKey: normalizeKey(name) })
    .where(eq(tagGroups.id, id))
    .run().changes;
  if (!changed) throw new HttpError(404, 'Group not found');
}

export function deleteGroup(db: Db, id: number): void {
  if (!db.delete(tagGroups).where(eq(tagGroups.id, id)).run().changes) throw new HttpError(404, 'Group not found');
}

// ---- Tags ----

/** The tag in this group with the same name (case and width ignored), if any. */
export function findTag(db: Db, groupId: number, name: string): Tag | undefined {
  return db
    .select({ id: tags.id, groupId: tags.groupId, name: tags.name })
    .from(tags)
    .where(and(eq(tags.groupId, groupId), eq(tags.nameKey, normalizeKey(name))))
    .get();
}

/** Every tag in every group, for checking a new name against all of them. */
export function allTags(db: Db): Tag[] {
  return db.select({ id: tags.id, groupId: tags.groupId, name: tags.name }).from(tags).all();
}

/** Adds a tag after the group's last one. */
export function createTag(db: Db, groupId: number, name: string): Tag {
  if (!groupExists(db, groupId)) throw new HttpError(404, 'Group not found');
  const existing = findTag(db, groupId, name);
  if (existing) throw new HttpError(409, `“${existing.name}” already exists in this group`, { name: 'Already exists' });
  const position =
    (db
      .select({ m: max(tags.position) })
      .from(tags)
      .where(eq(tags.groupId, groupId))
      .get()?.m ?? -1) + 1;
  const t = db
    .insert(tags)
    .values({ groupId, name, nameKey: normalizeKey(name), position })
    .returning()
    .get();
  return { id: t.id, groupId: t.groupId, name: t.name };
}

export function renameTag(db: Db, id: number, name: string): void {
  const tag = db.select({ groupId: tags.groupId }).from(tags).where(eq(tags.id, id)).get();
  if (!tag) throw new HttpError(404, 'Tag not found');
  const clash = db
    .select({ id: tags.id })
    .from(tags)
    .where(and(eq(tags.groupId, tag.groupId), eq(tags.nameKey, normalizeKey(name)), ne(tags.id, id)))
    .get();
  if (clash) throw new HttpError(409, 'That name is already used in this group', { name: 'Already exists' });
  db.update(tags)
    .set({ name, nameKey: normalizeKey(name) })
    .where(eq(tags.id, id))
    .run();
}

export function deleteTag(db: Db, id: number): void {
  if (!db.delete(tags).where(eq(tags.id, id)).run().changes) throw new HttpError(404, 'Tag not found');
}
