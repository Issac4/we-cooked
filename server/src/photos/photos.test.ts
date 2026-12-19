import http from 'node:http';
import type { AddressInfo } from 'node:net';
import sharp from 'sharp';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { fetchImage, isPublicAddress } from './fetch-image.js';

describe('isPublicAddress', () => {
  it.each([
    ['8.8.8.8', true],
    ['142.250.72.14', true],
    ['2606:4700::6810:85e5', true],
    ['127.0.0.1', false],
    ['10.1.2.3', false],
    ['172.16.0.1', false],
    ['172.31.255.255', false],
    ['192.168.2.108', false],
    ['169.254.169.254', false],
    ['100.64.0.1', false],
    ['0.0.0.0', false],
    ['224.0.0.1', false],
    ['::1', false],
    ['::', false],
    ['fd00::1', false],
    ['fe80::1', false],
    ['::ffff:192.168.1.1', false],
    ['::ffff:8.8.8.8', true],
    // The same private addresses written as hex, which is how new URL() spells them.
    ['::ffff:7f00:1', false],
    ['::ffff:c0a8:26c', false],
    ['0:0:0:0:0:ffff:7f00:0001', false],
    ['::ffff:808:808', true],
    ['64:ff9b::a9fe:a9fe', false],
    ['64:ff9b::808:808', true],
    ['64:ff9b:1::808:808', false],
    ['::7f00:1', false],
    ['::ffff:0:7f00:1', false],
    ['2002:7f00:1::', false],
    ['2001:0:4136:e378:8000:63bf:3fff:fdd2', false],
    ['2001:db8::1', false],
    ['3fff::1', false],
    ['100::1', false],
    ['fec0::1', false],
    ['ff02::1', false],
    ['fe80::1%eth0', false],
    ['2a00:1450:4009:81f::200e', true],
    ['not-an-ip', false],
  ])('%s → %s', (ip, expected) => {
    expect(isPublicAddress(ip)).toBe(expected);
  });
});

describe('fetchImage refuses anything that is not a public web address', () => {
  let server: http.Server;
  let port = 0;
  beforeAll(async () => {
    const png = await sharp({ create: { width: 10, height: 10, channels: 3, background: '#fff' } })
      .png()
      .toBuffer();
    server = http.createServer((_req, res) => {
      res.writeHead(200, { 'content-type': 'image/png' });
      res.end(png);
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    port = (server.address() as AddressInfo).port;
  });
  afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

  it.each([
    () => `http://127.0.0.1:${port}/photo.png`,
    () => `http://localhost:${port}/photo.png`,
    () => 'http://192.168.2.108/photo.png',
    () => 'http://169.254.169.254/latest/meta-data/',
    () => 'http://[::1]/photo.png',
    () => `http://[::ffff:127.0.0.1]:${port}/photo.png`,
    () => 'http://[64:ff9b::169.254.169.254]/latest/meta-data/',
    () => 'file:///etc/passwd',
    () => 'ftp://example.com/photo.png',
    () => 'http://user:pass@example.com/photo.png',
    () => 'not a link',
  ])('refuses %#', async (make) => {
    await expect(fetchImage(make())).rejects.toMatchObject({ status: 400 });
  });

  it('says why a local address is refused', async () => {
    await expect(fetchImage(`http://localhost:${port}/photo.png`)).rejects.toThrow(/private or local address/);
  });
});

describe('fetchImage with a misbehaving site', () => {
  let server: http.Server;
  let port = 0;
  beforeAll(async () => {
    server = http.createServer((req, res) => {
      if (req.url === '/bad-redirect') return void res.writeHead(302, { location: 'http://[' }).end();
      if (req.url === '/to-private') return void res.writeHead(302, { location: 'http://[::ffff:7f00:1]/' }).end();
      // Never finishes, but sends a byte often enough to never look idle.
      res.writeHead(200, { 'content-type': 'image/png' });
      const drip = setInterval(() => res.write('x'), 20);
      res.on('close', () => clearInterval(drip));
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    port = (server.address() as AddressInfo).port;
  });
  afterEach(() => vi.restoreAllMocks());
  afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

  /** Sends requests for a public address to the local test server instead. */
  function reroute() {
    const real = http.get;
    vi.spyOn(http, 'get').mockImplementation(((url: URL, options: http.RequestOptions, cb: (res: http.IncomingMessage) => void) =>
      real(`http://127.0.0.1:${port}${url.pathname}`, options, cb)) as typeof http.get);
  }

  it('refuses a redirect that is not a link', async () => {
    reroute();
    await expect(fetchImage('http://93.184.216.34/bad-redirect')).rejects.toMatchObject({ status: 400 });
  });

  it('refuses a redirect to a private address', async () => {
    reroute();
    await expect(fetchImage('http://93.184.216.34/to-private')).rejects.toThrow(/private or local address/);
  });

  it('gives up on a download that trickles in forever', async () => {
    reroute();
    await expect(fetchImage('http://93.184.216.34/slow', 200)).rejects.toMatchObject({ status: 400, message: expect.stringMatching(/too long/) });
  }, 3000);
});
