import type { z } from 'zod';
import { ApiError as ApiErrorSchema } from '@wecooked/shared';

/** A failed API call, with per-field messages when the server sent them. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly fields: Record<string, string> = {},
  ) {
    super(message);
  }
}

let signedOut: (() => void) | null = null;

/** Called when a request is refused because this device is not signed in (401). */
export function onSignedOut(handler: () => void) {
  signedOut = handler;
}

/** JSON, or undefined when the body is empty or not JSON (a proxy's error page). */
function parseJson(text: string): { ok: true; data: unknown } | { ok: false } {
  if (!text) return { ok: true, data: undefined };
  try {
    return { ok: true, data: JSON.parse(text) };
  } catch {
    return { ok: false };
  }
}

const badAnswer = (status: number) => new ApiError(status, `The server did not answer properly (${status}). Try again in a moment.`);

async function call<T>(method: string, path: string, body?: unknown, schema?: z.ZodType<T>, signal?: AbortSignal): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers: body === undefined ? undefined : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal,
    });
  } catch (err) {
    // Cancelled on purpose (a newer search replaced it): pass that on, it is not a lost connection.
    if (signal?.aborted) throw signal.reason ?? err;
    throw new ApiError(0, 'Cannot reach the server. Check your connection and try again.');
  }

  // Sign-in requests answer 401 for a wrong password, and /admin has its own lock: not a lost sign-in.
  if (res.status === 401 && !path.startsWith('/auth/') && !path.startsWith('/admin/')) signedOut?.();
  const json = parseJson(await res.text());
  if (!json.ok) throw badAnswer(res.status);
  if (!res.ok) {
    const parsed = ApiErrorSchema.safeParse(json.data);
    throw parsed.success
      ? new ApiError(res.status, parsed.data.error, parsed.data.fields)
      : new ApiError(res.status, `Request failed (${res.status})`);
  }
  return schema ? schema.parse(json.data) : (json.data as T);
}

export const api = {
  /** `signal` lets TanStack Query cancel a request nobody waits for any more (pass the queryFn's `signal`). */
  get: <T>(path: string, schema?: z.ZodType<T>, { signal }: { signal?: AbortSignal } = {}) => call<T>('GET', path, undefined, schema, signal),
  post: <T>(path: string, body: unknown = {}, schema?: z.ZodType<T>) => call<T>('POST', path, body, schema),
  put: <T>(path: string, body: unknown, schema?: z.ZodType<T>) => call<T>('PUT', path, body, schema),
  patch: <T>(path: string, body: unknown, schema?: z.ZodType<T>) => call<T>('PATCH', path, body, schema),
  del: <T>(path: string, schema?: z.ZodType<T>) => call<T>('DELETE', path, undefined, schema),
};

/** Uploads one photo (multipart) and returns its upload id. */
export async function uploadPhoto(file: File): Promise<{ id: string }> {
  const form = new FormData();
  form.set('file', file);
  let res: Response;
  try {
    res = await fetch('/api/uploads', { method: 'POST', body: form });
  } catch {
    throw new ApiError(0, 'Cannot reach the server. Check your connection and try again.');
  }
  if (res.status === 401) signedOut?.();
  const json = parseJson(await res.text());
  if (!json.ok) throw badAnswer(res.status);
  const data = (json.data ?? {}) as { id?: string; error?: string };
  if (!res.ok || !data.id) throw new ApiError(res.status, data.error ?? `Upload failed (${res.status})`);
  return { id: data.id };
}

/** Field message for a form input, from a failed mutation. */
export function fieldError(error: unknown, field: string): string | undefined {
  return error instanceof ApiError ? error.fields[field] : undefined;
}

/** Top-of-form message: the error text unless it is only about specific fields. */
export function formError(error: unknown): string | undefined {
  if (!error) return undefined;
  if (error instanceof ApiError) return Object.keys(error.fields).length ? undefined : error.message;
  return 'Something went wrong. Please try again.';
}
