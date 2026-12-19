import { logError } from './log.js';

/**
 * Runs `task` at most once at a time: calling run() while it is running joins
 * the current run. idle() resolves when no run is in progress.
 */
export function singleFlight(task: () => Promise<void>) {
  let current: Promise<void> | null = null;
  return {
    run(): Promise<void> {
      current ??= task().finally(() => {
        current = null;
      });
      return current;
    },
    idle(): Promise<void> {
      return current ?? Promise.resolve();
    },
  };
}

interface ShutdownSteps {
  /** Stop taking requests and wait for open ones. */
  closeServer: () => Promise<void>;
  /** Wait for background work (housekeeping) that still uses the database. */
  idle: () => Promise<void>;
  closeDb: () => void;
  exit: (code: number) => void;
  log?: (message: string) => void;
  /** Give up and exit with an error after this long. */
  timeoutMs?: number;
}

/**
 * A signal handler that shuts down once, however many signals arrive (Docker
 * and Ctrl+C can both send one), and closes the database only after the
 * server and background work have finished with it.
 */
export function onceShutdown({ closeServer, idle, closeDb, exit, log = console.log, timeoutMs = 10_000 }: ShutdownSteps) {
  let started = false;
  return (signal: string) => {
    if (started) return;
    started = true;
    log(`${signal} received, shutting down`);
    const timer = setTimeout(() => exit(1), timeoutMs);
    timer.unref?.();
    void (async () => {
      let code = 0;
      try {
        await closeServer();
      } catch (err) {
        // Still let housekeeping finish and close the database properly.
        logError('shutdown_failed', err, { step: 'server' });
        code = 1;
      }
      try {
        await idle();
        closeDb();
      } catch (err) {
        logError('shutdown_failed', err, { step: 'database' });
        code = 1;
      }
      clearTimeout(timer);
      exit(code);
    })();
  };
}
