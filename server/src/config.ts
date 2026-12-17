import path from 'node:path';

/**
 * SPROUT_URL and SPROUT_KEY, both shown by Sprout under Connect an app. The address must be the
 * connect address itself, so the key is never sent to a list page by mistake. Plain http is only
 * for trying Sprout on this computer. The messages never repeat the key.
 */
function readSprout(address = '', key = '', production = false): Config['sprout'] {
  if (!address && !key) return null;
  if (!address || !key) throw new Error('Set both SPROUT_URL and SPROUT_KEY, or neither');
  const url = URL.canParse(address) ? new URL(address) : null;
  const local = !production && url?.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname);
  const exact = !!url && url.pathname.endsWith('/api/connect/items') && !url.search && !url.hash && !address.includes('?') && !address.includes('#');
  if (!url || (url.protocol !== 'https:' && !local) || url.username || url.password || !exact) {
    throw new Error('SPROUT_URL must be the https address Sprout shows under Connect an app, ending in /api/connect/items');
  }
  if (!/^sprout_[\w-]+$/.test(key)) throw new Error('SPROUT_KEY must be a key made in Sprout, starting with sprout_');
  return { url: url.href, key };
}

export interface Config {
  production: boolean;
  port: number;
  /** Folder holding the SQLite file and uploaded photos. */
  dataDir: string;
  /** Folder with the built web app (index.html + assets). Empty = API only. */
  webDir: string;
  /** Where "Send to Sprout" sends the shopping list. Null = not connected, so the button is hidden. */
  sprout: { url: string; key: string } | null;
  migrationsDir: string;
  /** Shared password that unlocks /admin. */
  adminPassword: string;
  /** Public address, used in invite links and share previews. */
  publicUrl: string;
  version: string;
}

const MIN_ADMIN_PASSWORD = 16;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const production = env.NODE_ENV === 'production';
  const cwd = process.cwd();
  const adminPassword = env.ADMIN_PASSWORD ?? '';

  if (production && adminPassword.length < MIN_ADMIN_PASSWORD) {
    throw new Error(
      `ADMIN_PASSWORD must be set and at least ${MIN_ADMIN_PASSWORD} characters long. ` +
        'Generate one with: openssl rand -base64 24',
    );
  }

  return {
    production,
    port: Number(env.PORT ?? 8000),
    dataDir: path.resolve(env.DATA_DIR ?? path.join(cwd, 'data')),
    webDir: env.WEB_DIR !== undefined ? env.WEB_DIR : path.resolve(cwd, '../web/dist'),
    sprout: readSprout(env.SPROUT_URL?.trim(), env.SPROUT_KEY?.trim(), production),
    migrationsDir: path.resolve(env.MIGRATIONS_DIR ?? path.join(cwd, 'drizzle')),
    adminPassword: adminPassword || 'dev-admin-password',
    publicUrl: (env.PUBLIC_URL ?? `http://localhost:${env.PORT ?? 8000}`).replace(/\/$/, ''),
    version: env.APP_VERSION ?? 'dev',
  };
}
