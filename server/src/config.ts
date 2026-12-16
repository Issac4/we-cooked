import path from 'node:path';

export interface Config {
  production: boolean;
  port: number;
  /** Folder holding the SQLite file and uploaded photos. */
  dataDir: string;
  /** Folder with the built web app (index.html + assets). Empty = API only. */
  webDir: string;
  migrationsDir: string;
  /** Shared password that unlocks /admin. */
  adminPassword: string;
  /** Public address without a trailing slash. Used in links, and the only site that may send writes. */
  publicUrl: string;
  /** Which proxy header to believe for the visitor's address; false = none, people connect directly. */
  trustProxy: false | 'cloudflare' | 'x-forwarded-for';
  version: string;
  /** Things worth fixing that do not stop the app from starting. */
  warnings: string[];
}

const MIN_ADMIN_PASSWORD = 16;

function readPort(value: string | undefined): number {
  const port = Number(value || 8000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error(`PORT must be a number from 1 to 65535, not "${value}"`);
  return port;
}

function readPublicUrl(value: string | undefined, port: number): string {
  const address = value || `http://localhost:${port}`;
  const url = URL.canParse(address) ? new URL(address) : null;
  if (!url || !/^https?:$/.test(url.protocol) || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    throw new Error(`PUBLIC_URL must be just the address of the site, like https://recipes.example.com, not "${value}"`);
  }
  return url.origin;
}

function readTrustProxy(value: string | undefined): Config['trustProxy'] {
  if (!value || value === 'false') return false;
  if (value === 'true' || value === 'cloudflare') return 'cloudflare';
  if (value === 'x-forwarded-for') return value;
  throw new Error(`TRUST_PROXY must be true (Cloudflare), x-forwarded-for (another proxy) or false, not "${value}"`);
}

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

  const port = readPort(env.PORT);
  const publicUrl = readPublicUrl(env.PUBLIC_URL, port);
  const warnings: string[] = [];
  if (production && !env.TRUST_PROXY && publicUrl.startsWith('https://')) {
    warnings.push(
      'TRUST_PROXY is not set. Behind Cloudflare Tunnel set TRUST_PROXY=true, behind another proxy TRUST_PROXY=x-forwarded-for; ' +
        'otherwise all visitors count as one and a few wrong passwords block everyone. Set it to false to hide this message.',
    );
  }

  return {
    production,
    port,
    dataDir: path.resolve(env.DATA_DIR ?? path.join(cwd, 'data')),
    webDir: env.WEB_DIR !== undefined ? env.WEB_DIR : path.resolve(cwd, '../web/dist'),
    migrationsDir: path.resolve(env.MIGRATIONS_DIR ?? path.join(cwd, 'drizzle')),
    adminPassword: adminPassword || 'dev-admin-password',
    publicUrl,
    trustProxy: readTrustProxy(env.TRUST_PROXY),
    version: env.APP_VERSION ?? 'dev',
    warnings,
  };
}
