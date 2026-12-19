import path from 'node:path';
import { serve } from '@hono/node-server';
import { loadConfig } from './config.js';
import { openDb } from './db/index.js';
import { createApp } from './app.js';
import { purgeExpiredSessions } from './auth/sessions.js';
import { purgeTrash } from './recipes/service.js';
import { seedDefaultTags } from './tags/service.js';
import { seedDefaultRows } from './plan/rows.js';
import { cleanOrphanUploads } from './uploads/service.js';
import { runChores } from './housekeeping.js';
import { onceShutdown, singleFlight } from './lifecycle.js';

let config: ReturnType<typeof loadConfig>;
try {
  config = loadConfig();
} catch (err) {
  console.error(`Cannot start: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
}

for (const warning of config.warnings) console.warn(`Warning: ${warning}`);

const db = openDb(path.join(config.dataDir, 'wecooked.db'), config.migrationsDir);
seedDefaultTags(db);
seedDefaultRows(db);
const app = createApp({ config, db });

/** Hourly housekeeping: old sessions, 30-day-old Trash, photos no recipe uses. One run at a time. */
const housekeeping = singleFlight(() =>
  runChores([
    { name: 'sessions', run: () => purgeExpiredSessions(db) },
    { name: 'trash', run: () => purgeTrash(db) },
    { name: 'photos', run: () => cleanOrphanUploads(db, config.dataDir) },
  ]),
);
void housekeeping.run();
const timer = setInterval(() => void housekeeping.run(), 60 * 60 * 1000);
timer.unref();

const server = serve({ fetch: app.fetch, port: config.port }, (info) => {
  console.log(`We Cooked ${config.version} listening on http://localhost:${info.port}`);
});

const shutdown = onceShutdown({
  closeServer: () =>
    new Promise<void>((resolve, reject) => {
      clearInterval(timer);
      server.close((err) => (err ? reject(err) : resolve()));
    }),
  idle: housekeeping.idle,
  closeDb: () => db.$client.close(),
  exit: (code) => process.exit(code),
});
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
