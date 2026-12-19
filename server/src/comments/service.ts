import { and, desc, eq, inArray, isNotNull, isNull, type SQL } from 'drizzle-orm';
import { CommentInput, type Comment, type RatingSummary } from '@wecooked/shared';
import type { Db } from '../db/index.js';
import { comments, recipes, users } from '../db/schema.js';
import { HttpError, validate } from '../errors.js';

/** Notes, newest first, marked "mine" for the member reading them. */
function selectComments(db: Db, where: SQL, viewerId: number | null): Comment[] {
  return db
    .select({
      id: comments.id,
      recipeId: comments.recipeId,
      authorId: comments.authorId,
      author: users.username,
      body: comments.body,
      rating: comments.rating,
      createdAt: comments.createdAt,
      editedAt: comments.editedAt,
    })
    .from(comments)
    .leftJoin(users, eq(users.id, comments.authorId))
    .where(where)
    .orderBy(desc(comments.createdAt), desc(comments.id))
    .all()
    .map(({ authorId, ...c }) => ({ ...c, mine: viewerId !== null && authorId === viewerId }));
}

/** A recipe's notes; none for one that is missing or in the Trash. */
export function listComments(db: Db, recipeId: number, viewerId: number | null): Comment[] {
  requireNotesRecipe(db, recipeId);
  return selectComments(db, eq(comments.recipeId, recipeId), viewerId);
}

function commentById(db: Db, id: number, viewerId: number): Comment {
  return selectComments(db, eq(comments.id, id), viewerId)[0]!;
}

/** Removed members can no longer be told apart, so their ratings count as one voice. Same words as the notes. */
const FORMER_MEMBER = 'A former member';

/**
 * Household rating per recipe: each member's most recent rating counts once, so someone
 * who rates a dish every time they cook it doesn't outweigh everyone else.
 */
export function ratingsFor(db: Db, recipeIds: number[]): Map<number, RatingSummary> {
  const out = new Map<number, RatingSummary>();
  if (!recipeIds.length) return out;
  const rows = db
    .select({ recipeId: comments.recipeId, authorId: comments.authorId, name: users.username, rating: comments.rating })
    .from(comments)
    // Left join: a removed member's hearts still count, like their notes still show.
    .leftJoin(users, eq(users.id, comments.authorId))
    .where(and(inArray(comments.recipeId, recipeIds), isNotNull(comments.rating)))
    .orderBy(desc(comments.createdAt), desc(comments.id))
    .all();
  const seen = new Set<string>();
  const people = new Map<number, { name: string; rating: number }[]>();
  for (const r of rows) {
    const key = `${r.recipeId}:${r.authorId}`;
    if (seen.has(key)) continue; // an older rating by the same member
    seen.add(key);
    const list = people.get(r.recipeId) ?? [];
    list.push({ name: r.name ?? FORMER_MEMBER, rating: r.rating! });
    people.set(r.recipeId, list);
  }
  for (const [recipeId, list] of people) {
    list.sort((a, b) => a.name.localeCompare(b.name));
    const average = Math.round((list.reduce((sum, p) => sum + p.rating, 0) / list.length) * 10) / 10;
    out.set(recipeId, { average, count: list.length, people: list });
  }
  return out;
}

/** Notes follow their recipe: none on one that is missing or in Trash. */
function requireNotesRecipe(db: Db, id: number): void {
  const recipe = db
    .select({ id: recipes.id })
    .from(recipes)
    .where(and(eq(recipes.id, id), isNull(recipes.deletedAt)))
    .get();
  if (!recipe) throw new HttpError(404, 'Recipe not found');
}

export function addComment(db: Db, recipeId: number, authorId: number, input: CommentInput): Comment {
  requireNotesRecipe(db, recipeId);
  const { body, rating } = validate(CommentInput, input);
  const row = db.insert(comments).values({ recipeId, authorId, body, rating, createdAt: Date.now() }).returning({ id: comments.id }).get();
  return commentById(db, row.id, authorId);
}

/** The comment, if this member wrote it. */
function ownComment(db: Db, id: number, userId: number) {
  const row = db.select({ id: comments.id, authorId: comments.authorId }).from(comments).where(eq(comments.id, id)).get();
  if (!row) throw new HttpError(404, 'Note not found');
  if (row.authorId !== userId) throw new HttpError(403, 'You can only change your own notes');
  return row;
}

export function editComment(db: Db, id: number, userId: number, input: CommentInput): Comment {
  ownComment(db, id, userId);
  const { body, rating } = validate(CommentInput, input);
  db.update(comments).set({ body, rating, editedAt: Date.now() }).where(eq(comments.id, id)).run();
  return commentById(db, id, userId);
}

export function deleteComment(db: Db, id: number, userId: number): void {
  ownComment(db, id, userId);
  db.delete(comments).where(eq(comments.id, id)).run();
}
