/**
 * Error log: one JSON line per event on stderr, so `docker logs` can be searched
 * ("event":"request_failed") and read by log tools.
 */
export function logError(event: string, err: unknown, details: Record<string, unknown> = {}): void {
  const error = err instanceof Error ? { error: err.message, stack: err.stack } : { error: String(err) };
  console.error(JSON.stringify({ time: new Date().toISOString(), level: 'error', event, ...details, ...error }));
}

/**
 * A request path fit for the log: long random parts (sign-up, password reset and photo
 * links carry a secret token in the path) become ":token". The query string is never passed in.
 */
export function safePath(path: string): string {
  return path
    .split('/')
    .map((part) => (/^[A-Za-z0-9_-]{16,}$/.test(part) && /[A-Za-z]/.test(part) ? ':token' : part))
    .join('/');
}
