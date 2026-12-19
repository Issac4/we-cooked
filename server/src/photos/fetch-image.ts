import dns from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import { HttpError } from '../errors.js';
import { MAX_UPLOAD_BYTES } from '../uploads/service.js';

/** Longest silence while waiting for the site. */
const IDLE_TIMEOUT_MS = 15_000;
/** Longest the whole download may take, redirects included. */
const TOTAL_TIMEOUT_MS = 30_000;
const MAX_REDIRECTS = 3;

function v4Public(ip: string): boolean {
  const [a = 0, b = 0, c = 0] = ip.split('.').map(Number);
  if (a === 0 || a === 10 || a === 127 || a >= 224) return false; // this-network, private, loopback, multicast/reserved
  if (a === 100 && b >= 64 && b <= 127) return false; // carrier-grade NAT
  if (a === 169 && b === 254) return false; // link-local (incl. cloud metadata)
  if (a === 172 && b >= 16 && b <= 31) return false;
  if (a === 192 && b === 168) return false;
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return false;
  if (a === 198 && (b === 18 || b === 19)) return false; // benchmarking
  if (a === 198 && b === 51 && c === 100) return false; // documentation
  if (a === 203 && b === 0 && c === 113) return false; // documentation
  return true;
}

/** The eight 16-bit groups of a valid IPv6 address, with "::" and a dotted IPv4 ending written out. */
function hextets(ip: string): number[] {
  const groups = (part: string) =>
    part
      .split(':')
      .filter(Boolean)
      .flatMap((g) => {
        if (!g.includes('.')) return [parseInt(g, 16)];
        const [a = 0, b = 0, c = 0, d = 0] = g.split('.').map(Number);
        return [a * 256 + b, c * 256 + d];
      });
  const [head = '', tail] = ip.split('::');
  const start = groups(head);
  if (tail === undefined) return start;
  const end = groups(tail);
  return [...start, ...Array<number>(8 - start.length - end.length).fill(0), ...end];
}

/**
 * IPv6: only 2000::/3 is handed out for the public internet, so everything else
 * (loopback, link-local, unique local, multicast, …) is refused. Addresses that
 * carry an IPv4 address inside are judged by that IPv4 address.
 */
function v6Public(ip: string): boolean {
  const h = hextets(ip) as [number, number, number, number, number, number, number, number];
  const v4 = (hi: number, lo: number) => v4Public([hi >> 8, hi & 255, lo >> 8, lo & 255].join('.'));
  const zeros = (from: number, to: number) => h.slice(from, to).every((x) => x === 0);

  if (zeros(0, 5) && h[5] === 0xffff) return v4(h[6], h[7]); // ::ffff:0:0/96, IPv4-mapped
  if (h[0] === 0x64 && h[1] === 0xff9b && zeros(2, 6)) return v4(h[6], h[7]); // 64:ff9b::/96, NAT64
  if ((h[0] & 0xe000) !== 0x2000) return false;
  if (h[0] === 0x2001 && h[1] < 0x200) return false; // 2001::/23, Teredo and other special uses
  if (h[0] === 0x2001 && h[1] === 0xdb8) return false; // documentation
  if (h[0] === 0x2002) return v4(h[1], h[2]); // 2002::/16, 6to4
  if (h[0] === 0x3fff && h[1] < 0x1000) return false; // 3fff::/20, documentation
  return true;
}

/** True only for addresses on the public internet (not the home network, the server itself, or reserved ranges). */
export function isPublicAddress(ip: string): boolean {
  if (net.isIPv4(ip)) return v4Public(ip);
  // A zone ("fe80::1%eth0") only exists on local addresses.
  return net.isIPv6(ip) && !ip.includes('%') && v6Public(ip);
}

/**
 * DNS lookup used for the actual connection, so a name that resolves to a
 * private address is refused at connect time (no "check, then re-resolve" gap).
 */
const safeLookup: net.LookupFunction = (hostname, options, callback) => {
  dns.lookup(hostname, { all: true, family: options.family }, (err, addresses) => {
    if (err) return callback(err, '', 4);
    const list = addresses as dns.LookupAddress[];
    if (!list.length || list.some((a) => !isPublicAddress(a.address))) {
      return callback(Object.assign(new Error('blocked address'), { code: 'EBLOCKED' }), '', 4);
    }
    if (options.all) return (callback as unknown as (e: null, a: dns.LookupAddress[]) => void)(null, list);
    callback(null, list[0]!.address, list[0]!.family);
  });
};

function getOnce(url: URL, signal: AbortSignal): Promise<{ status: number; location?: string; type: string; body?: Buffer }> {
  return new Promise((resolve, reject) => {
    const tooSlow = () => new HttpError(400, 'The photo link took too long to answer');
    const failed = (err: NodeJS.ErrnoException) => {
      if (err instanceof HttpError) return reject(err);
      if (signal.aborted) return reject(tooSlow());
      if (err.code === 'EBLOCKED') return reject(new HttpError(400, 'That link points to a private or local address, which is not allowed'));
      reject(new HttpError(400, `Could not download the photo (${err.code ?? err.message})`));
    };
    const client = url.protocol === 'https:' ? https : http;
    const req = client.get(
      url,
      { lookup: safeLookup, signal, timeout: IDLE_TIMEOUT_MS, headers: { 'User-Agent': 'WeCooked/2 (recipe photo)', Accept: 'image/*' } },
      (res) => {
        const status = res.statusCode ?? 0;
        // Nothing below needs the body of a redirect or an error, so stop receiving it.
        if (status >= 300 && status < 400) {
          res.destroy();
          return resolve({ status, location: res.headers.location, type: '' });
        }
        if (status !== 200) {
          res.destroy();
          return resolve({ status, type: '' });
        }
        const declared = Number(res.headers['content-length'] ?? 0);
        if (declared > MAX_UPLOAD_BYTES) {
          res.destroy();
          return reject(new HttpError(400, 'That photo is larger than 15 MB'));
        }
        const chunks: Buffer[] = [];
        let size = 0;
        res.on('data', (chunk: Buffer) => {
          size += chunk.length;
          if (size > MAX_UPLOAD_BYTES) {
            res.destroy();
            reject(new HttpError(400, 'That photo is larger than 15 MB'));
          } else chunks.push(chunk);
        });
        res.on('end', () => resolve({ status, type: String(res.headers['content-type'] ?? ''), body: Buffer.concat(chunks) }));
        res.on('error', failed);
      },
    );
    req.on('timeout', () => req.destroy(tooSlow()));
    req.on('error', failed);
  });
}

/** Downloads an image from a public http(s) link, following at most 3 redirects. */
export async function fetchImage(link: string, totalMs = TOTAL_TIMEOUT_MS): Promise<Buffer> {
  const signal = AbortSignal.timeout(totalMs);
  let url: URL;
  try {
    url = new URL(link);
  } catch {
    throw new HttpError(400, 'That is not a valid link');
  }
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new HttpError(400, 'Only http and https links are allowed');
    if (url.username || url.password) throw new HttpError(400, 'Links with a username or password are not allowed');
    const host = url.hostname.replace(/^\[|\]$/g, '');
    if (net.isIP(host) && !isPublicAddress(host)) throw new HttpError(400, 'That link points to a private or local address, which is not allowed');

    const res = await getOnce(url, signal);
    if (res.location) {
      try {
        url = new URL(res.location, url);
      } catch {
        throw new HttpError(400, 'The photo link redirected to something that is not a link');
      }
      continue;
    }
    if (!res.body) throw new HttpError(400, `The photo link answered with status ${res.status}`);
    return res.body;
  }
  throw new HttpError(400, 'The photo link redirected too many times');
}
