import net from 'node:net';
import type { Context, MiddlewareHandler } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { getCookie } from 'hono/cookie';
import { getConnInfo } from '@hono/node-server/conninfo';
import type { z } from 'zod';
import type { ApiError } from '@wecooked/shared';
import type { AppEnv } from './env.js';
import { HttpError, validate } from './errors.js';
import { MAX_UPLOAD_BYTES } from './uploads/service.js';
import { ADMIN_COOKIE, readSession, SESSION_COOKIE } from './auth/sessions.js';
import { isApiKeyHeader, readApiKey } from './auth/api-keys.js';

export { HttpError };

/** Parses the JSON body with a shared zod schema; field messages go back to the form. */
export async function parseBody<S extends z.ZodType>(c: Context<AppEnv>, schema: S): Promise<z.infer<S>> {
  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    throw new HttpError(400, 'Expected a JSON body');
  }
  return validate(schema, raw);
}

export function errorResponse(c: Context, err: HttpError) {
  const body: ApiError = { error: err.message, ...(err.fields ? { fields: err.fields } : {}) };
  return c.json(body, err.status);
}

/**
 * The visitor's IP. Behind a proxy (TRUST_PROXY) that is the address in the header
 * that proxy sets itself. Any other header may come from the visitor, so it is ignored.
 */
export function clientIp(c: Context<AppEnv>): string {
  const { trustProxy } = c.var.config;
  if (trustProxy) {
    // Cloudflare replaces cf-connecting-ip. Other proxies add the address they saw to the end of x-forwarded-for.
    const header = trustProxy === 'cloudflare' ? c.req.header('cf-connecting-ip') : c.req.header('x-forwarded-for')?.split(',').at(-1);
    const reported = header?.trim();
    if (reported && net.isIP(reported)) return reported;
  }
  try {
    return getConnInfo(c).remote.address ?? 'unknown';
  } catch {
    return 'unknown';
  }
}

/**
 * Puts the signed-in member (or null for guests) on the context. An
 * "Authorization: Bearer wc_…" header signs the request in as the key's owner.
 * Other Authorization headers (a proxy's login, another service's token) are
 * not ours and are ignored.
 */
export const loadSession: MiddlewareHandler<AppEnv> = async (c, next) => {
  const auth = c.req.header('authorization');
  if (isApiKeyHeader(auth)) {
    const found = readApiKey(c.var.db, auth);
    if (!found) throw new HttpError(401, 'That API key is not valid (it may have been revoked)');
    c.set('user', found.user);
    c.set('apiKey', found.apiKey);
    c.set('session', null);
  } else {
    const found = readSession(c);
    c.set('user', found?.user ?? null);
    c.set('session', found?.session ?? null);
    c.set('apiKey', null);
  }
  await next();
};

/** Blocks guests, and read-only API keys on anything that changes data. */
export const requireMember: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (!c.var.user) throw new HttpError(401, 'Please sign in first');
  const writing = !['GET', 'HEAD', 'OPTIONS'].includes(c.req.method);
  if (writing && c.var.apiKey && c.var.apiKey.scope !== 'write') throw new HttpError(403, 'This API key is read-only');
  await next();
};

/**
 * Only a person in a browser, never an API key: account and key management,
 * household settings, and anything that deletes or removes something.
 */
export const humanOnly: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (c.var.apiKey) throw new HttpError(403, 'API keys cannot do this. Sign in on the website instead.');
  if (!c.var.user) throw new HttpError(401, 'Please sign in first');
  await next();
};

/**
 * Cross-site request protection for writes. A browser says where a write comes
 * from, and that must be this site: PUBLIC_URL, down to http/https and the port.
 * Without that information a request may not use a sign-in cookie. (API keys and
 * one-time upload links are not cookies: a browser never sends them by itself.)
 */
export const sameOrigin: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (!['GET', 'HEAD', 'OPTIONS'].includes(c.req.method) && !fromThisSite(c)) {
    throw new HttpError(403, `This request did not come from ${c.var.config.publicUrl}, so it was blocked. Open We Cooked at that address and try again.`);
  }
  await next();
};

function fromThisSite(c: Context<AppEnv>): boolean {
  const { production, publicUrl } = c.var.config;
  const origin = c.req.header('origin');
  if (origin) {
    if (origin === publicUrl) return true;
    // While developing, the web app runs on its own port in front of this server.
    return !production && URL.canParse(origin) && new URL(origin).host === c.req.header('host');
  }
  const site = c.req.header('sec-fetch-site');
  if (site) return site === 'same-origin';
  return !getCookie(c, SESSION_COOKIE) && !getCookie(c, ADMIN_COOKIE);
}

/** Largest JSON request; photos have their own, higher limit. */
const MAX_BODY_BYTES = 1024 * 1024;

/** Photos: the largest accepted upload, plus room for the multipart wrapping. */
export const photoBodyLimit = bodyLimit({
  maxSize: MAX_UPLOAD_BYTES + 64 * 1024,
  onError: () => {
    throw new HttpError(400, 'That photo is too large. The limit is 15 MB.');
  },
});

/** Reads the "file" field of a multipart upload, within the size limit. */
export async function readPhotoField(c: Context): Promise<Buffer> {
  const body = await c.req.parseBody();
  const file = body.file;
  if (!(file instanceof File)) throw new HttpError(400, 'Send the photo as a multipart field named "file"');
  if (file.size > MAX_UPLOAD_BYTES) throw new HttpError(400, 'That photo is too large. The limit is 15 MB.');
  return Buffer.from(await file.arrayBuffer());
}

export const jsonBodyLimit = bodyLimit({
  maxSize: MAX_BODY_BYTES,
  onError: () => {
    throw new HttpError(413, 'That is too much to save at once. The limit is 1 MB.');
  },
});
