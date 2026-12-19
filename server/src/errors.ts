import type { z } from 'zod';

/** A refusal the caller can act on: becomes an HTTP error on the website and a tool error for agents. */
export class HttpError extends Error {
  constructor(
    readonly status: 400 | 401 | 403 | 404 | 409 | 410 | 413 | 429,
    message: string,
    readonly fields?: Record<string, string>,
  ) {
    super(message);
  }
}

/** The message for input that fails its schema; the fields say what to fix. */
export const CHECK_FIELDS = 'Please check the highlighted fields';

/** Checks input with a shared zod schema; each field's first problem goes back with the error. */
export function validate<S extends z.ZodType>(schema: S, raw: unknown): z.infer<S> {
  const result = schema.safeParse(raw);
  if (result.success) return result.data;
  const fields: Record<string, string> = {};
  for (const issue of result.error.issues) {
    const key = issue.path.join('.') || '_';
    fields[key] ??= issue.message;
  }
  throw new HttpError(400, CHECK_FIELDS, fields);
}
