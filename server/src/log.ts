/**
 * Error log: one JSON line per event on stderr, so `docker logs` can be searched
 * ("event":"request_failed") and read by log tools.
 */
export function logError(event: string, err: unknown, details: Record<string, unknown> = {}): void {
  const error = err instanceof Error ? { error: err.message, stack: err.stack } : { error: String(err) };
  console.error(JSON.stringify({ time: new Date().toISOString(), level: 'error', event, ...details, ...error }));
}

/** Path parts whose next part is a secret token: sign-up, password reset and photo links. */
const SECRET_AFTER = new Set(['join', 'reset', 'photo-drop']);

/**
 * A request path fit for the log: the part after join/reset/photo-drop, and any part holding a
 * long random run (even with a stray "." or "%20" from a pasted link), becomes ":token".
 * The query string is never passed in.
 */
export function safePath(path: string): string {
  const parts = path.split('/');
  return parts.map((part, i) => (part && (SECRET_AFTER.has(parts[i - 1] ?? '') || looksRandom(part)) ? ':token' : part)).join('/');
}

function looksRandom(part: string): boolean {
  return (part.match(/[A-Za-z0-9_-]{16,}/g) ?? []).some((run) => /[A-Za-z]/.test(run));
}
