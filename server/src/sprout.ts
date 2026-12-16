import { addDays, shoppingKey, type SendToSprout, type SproutResult, SproutResult as SproutResultSchema } from '@wecooked/shared';
import type { Config } from './config.js';
import type { Db } from './db/index.js';
import { HttpError } from './http.js';
import { shoppingList } from './routes/shopping.js';

const TIMEOUT_MS = 15_000;

/**
 * Sends one week's ticked items to the household's Sprout inbox, with every meal they are for.
 * The list is built again here, so the browser only says what is ticked. Sprout treats the same
 * week as the same batch: sending again updates what is waiting there and never duplicates.
 *
 * Failures are 409 rather than 502, because Cloudflare can replace the message of a 502.
 */
export async function sendToSprout(db: Db, sprout: Config['sprout'], { from, items, typed }: SendToSprout): Promise<SproutResult> {
  if (!sprout) throw new HttpError(409, 'Sprout is not connected. Add SPROUT_URL and SPROUT_KEY to the server settings.');
  const list = shoppingList(db, from, addDays(from, 6));
  const ticked = new Set(items.map(shoppingKey));
  const tickedTyped = new Set(typed.map(shoppingKey));
  const body = {
    batch: from,
    items: list.items.filter((i) => ticked.has(shoppingKey(i.name))).map(({ name, optional, uses }) => ({ name, optional, uses })),
    typed: list.typed.filter((t) => tickedTyped.has(shoppingKey(t.name))).map(({ name, slots }) => ({ name: name.slice(0, 120), slots })),
  };
  if (!body.items.length && !body.typed.length) throw new HttpError(409, 'The meal plan has changed and none of these items are on it now. Reload the page and try again.');

  let res: Response;
  let data: unknown;
  try {
    res = await fetch(sprout.url, {
      method: 'POST',
      headers: { authorization: `Bearer ${sprout.key}`, 'content-type': 'application/json' },
      body: JSON.stringify(body),
      // The key must only ever go to the configured address.
      redirect: 'error',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    data = await res.json().catch(() => null);
  } catch {
    throw new HttpError(409, 'Could not reach Sprout. Try again in a moment; sending twice never adds items twice.');
  }
  if (res.status === 401) throw new HttpError(409, 'Sprout did not accept the key. It may have been disconnected: make a new one in Sprout and update SPROUT_KEY.');
  if (res.status === 429) throw new HttpError(409, 'Sprout has had too many requests. Try again later.');
  const result = SproutResultSchema.safeParse(data);
  if (!res.ok || !result.success) {
    const reason = (data as { error?: unknown } | null)?.error;
    throw new HttpError(409, typeof reason === 'string' && reason ? `Sprout said: ${reason.slice(0, 200)}` : 'Sprout could not take the list. Try again later.');
  }
  return result.data;
}
