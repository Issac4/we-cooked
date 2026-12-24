import { shoppingKey, type SendToSprout, type SproutResult, SproutResult as SproutResultSchema } from '@wecooked/shared';
import type { Config } from './config.js';
import type { Db } from './db/index.js';
import { HttpError } from './errors.js';
import { shoppingList } from './plan/shopping.js';

const TIMEOUT_MS = 15_000;
/** Sprout takes names of up to 120 characters (counted as JavaScript does). */
const NAME_MAX = 120;
const UNREACHABLE = 'Could not reach Sprout. Try again in a moment; sending twice never adds items twice.';

/** Cuts a name to Sprout's limit without splitting a character or emoji. */
export function fitName(name: string): string {
  if (name.length <= NAME_MAX) return name;
  let out = '';
  for (const { segment } of new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(name)) {
    if (out.length + segment.length > NAME_MAX) break;
    out += segment;
  }
  return out.trimEnd();
}

/** Joins entries whose names became the same once cut, so Sprout gets each name once. */
function mergeByName<T extends { name: string }>(entries: T[], merge: (a: T, b: T) => T): T[] {
  const byName = new Map<string, T>();
  for (const e of entries) {
    const entry = { ...e, name: fitName(e.name) };
    const key = shoppingKey(entry.name);
    const seen = byName.get(key);
    byName.set(key, seen ? merge(seen, entry) : entry);
  }
  return [...byName.values()];
}

/** A short reason in the server log. Never includes the key. */
function fail(message: string, reason: string): HttpError {
  console.warn(`Send to Sprout failed: ${reason}`);
  return new HttpError(409, message);
}

/** What one day needs, out of what is ticked. Empty lists tell Sprout that nothing is needed that day. */
function dayForSprout(db: Db, date: string, ticked: Set<string>, tickedTyped: Set<string>) {
  const list = shoppingList(db, date, date);
  return {
    date,
    items: mergeByName(
      list.items.filter((i) => ticked.has(shoppingKey(i.name))).map(({ name, optional, uses }) => ({ name, optional, uses: uses.map(({ row, title, amount }) => ({ row, title, amount })) })),
      (a, b) => ({ ...a, optional: a.optional && b.optional, uses: [...a.uses, ...b.uses] }),
    ),
    typed: mergeByName(
      list.typed.filter((t) => tickedTyped.has(shoppingKey(t.name))).map(({ name, slots }) => ({ name, slots: slots.map(({ row }) => ({ row })) })),
      (a, b) => ({ ...a, slots: [...a.slots, ...b.slots] }),
    ),
  };
}

/**
 * Sends the chosen days' ticked items to the household's Sprout inbox, with every meal they are for.
 * The list is built again here, so the browser only says which days and what is ticked. Sprout keeps
 * a record per day: sending a day again updates what is waiting for it, never duplicates, and leaves
 * the days not sent alone. It shows an item needed on several days as one line.
 *
 * Failures are 409 rather than 502, because Cloudflare can replace the message of a 502.
 */
export async function sendToSprout(db: Db, sprout: Config['sprout'], { days, items, typed }: SendToSprout): Promise<SproutResult> {
  if (!sprout) throw new HttpError(409, 'Sprout is not connected. Add SPROUT_URL and SPROUT_KEY to the server settings.');
  if (!days.length) throw new HttpError(409, 'No days were chosen. Reload the page and send again.');
  const ticked = new Set(items.map(shoppingKey));
  const tickedTyped = new Set(typed.map(shoppingKey));
  const body = { days: days.map((date) => dayForSprout(db, date, ticked, tickedTyped)) };
  if (!body.days.some((d) => d.items.length || d.typed.length)) {
    throw new HttpError(409, 'The meal plan has changed and none of these items are on it now. Reload the page and try again.');
  }

  let res: Response;
  let text: string;
  try {
    res = await fetch(sprout.url, {
      method: 'POST',
      headers: { authorization: `Bearer ${sprout.key}`, 'content-type': 'application/json' },
      body: JSON.stringify(body),
      // The key must only ever go to the configured address.
      redirect: 'error',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    // Inside the try: the connection can also drop or time out while the answer is arriving,
    // after Sprout may already have taken the items.
    text = await res.text();
  } catch (err) {
    throw fail(UNREACHABLE, err instanceof Error ? `${err.name}: ${err.message}` : 'network error');
  }
  let data: unknown = null;
  try {
    data = JSON.parse(text);
  } catch {
    // Not JSON, such as an error page in front of Sprout.
  }
  if (res.status === 401) throw fail('Sprout did not accept the key. It may have been disconnected: make a new one in Sprout and update SPROUT_KEY.', 'key not accepted (401)');
  if (res.status === 429) throw fail('Sprout has had too many requests. Try again later.', 'too many requests (429)');
  const result = SproutResultSchema.safeParse(data);
  if (!res.ok || !result.success) {
    const reason = (data as { error?: unknown } | null)?.error;
    const said = typeof reason === 'string' && reason ? reason.slice(0, 200) : '';
    throw fail(said ? `Sprout said: ${said}` : 'Sprout could not take the list. Try again later.', `HTTP ${res.status}${said ? `: ${said}` : res.ok ? ', unexpected answer' : ''}`);
  }
  return result.data;
}
