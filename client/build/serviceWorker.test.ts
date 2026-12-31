import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
// @ts-expect-error plain .mjs build helper without type declarations
import { listPrecache, writeServiceWorker, versionOf } from './serviceWorker.mjs';
import { boot as bootIn, MARK, SHELL_HTML, type Entry } from './serviceWorker.harness';

let dist: string;
const boot = (version?: string) => bootIn(dist, version);
const put = (rel: string, data: string) => {
  const p = path.join(dist, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, data);
};
beforeEach(() => {
  dist = fs.mkdtempSync(path.join(os.tmpdir(), 'sw-build-'));
  put('index.html', SHELL_HTML);
  put('assets/index-AAAAAAAA.js', 'a');
  put('assets/Lazy-BBBBBBBB.js', 'b');
  put('assets/index-AAAAAAAA.js.br', 'x');
  put('assets/index-AAAAAAAA.js.gz', 'x');
  put('icon-192.png', 'i');
  put('manifest.json', '{}');
  put('splash/390x844x3-p.png', 's');
  put('api/leak.json', '{}');
  put('.delivery.json', '{}');
});
afterEach(() => fs.rmSync(dist, { recursive: true, force: true }));

describe('listPrecache / writeServiceWorker', () => {
  // @covers FR-01.38
  it('lists every versioned file and the shell, not siblings, dot files, the worker or the splash images', async () => {
    const entries: Array<Entry & { hash: string }> = await listPrecache(dist);
    expect(entries.map((e) => e.url)).toEqual(['/', '/assets/Lazy-BBBBBBBB.js', '/assets/index-AAAAAAAA.js', '/icon-192.png', '/manifest.json']);
    expect(entries.find((e) => e.url === '/assets/Lazy-BBBBBBBB.js')!.revalidate).toBe(false);
    expect(entries.find((e) => e.url === '/icon-192.png')!.revalidate).toBe(true);
    expect(entries.find((e) => e.url === '/')!.revalidate).toBe(true);
  });

  // @covers FR-01.38
  it('the version changes with any precached byte and not with the worker itself', async () => {
    const a = await writeServiceWorker(dist);
    const again = await writeServiceWorker(dist);
    expect(again.version).toBe(a.version);
    put('assets/Lazy-BBBBBBBB.js', 'changed');
    expect((await writeServiceWorker(dist)).version).not.toBe(a.version);
    expect(versionOf(await listPrecache(dist))).toMatch(/^[0-9a-f]{16}$/);
    // any byte of the worker's own code gives a new cache name too, so a failed install never touches the active cache
    const entries = await listPrecache(dist);
    expect(versionOf(entries, 'code A')).not.toBe(versionOf(entries, 'code B'));
  });

  // @covers FR-01.38
  it('fails when there is no shell', async () => {
    fs.rmSync(path.join(dist, 'index.html'));
    await expect(writeServiceWorker(dist)).rejects.toThrow(/index\.html/);
  });
});

describe('the worker', () => {
  beforeEach(async () => {
    await writeServiceWorker(dist);
  });

  // @covers FR-01.38
  it('install stores the shell and every file in one cache named after the build, then takes over without waiting', async () => {
    const w = await boot();
    await w.run('install', {});
    const [name, store] = [...w.stores.entries()][0]!;
    expect(name).toMatch(/^shipwright-precache-[0-9a-f]{16}$/);
    expect([...store.keys()].sort()).toEqual(['/', '/assets/Lazy-BBBBBBBB.js', '/assets/index-AAAAAAAA.js', '/icon-192.png', '/manifest.json']);
    expect(w.calls.skip).toBe(1);
    // unhashed files and the shell skip the HTTP cache, hashed ones do not
    expect(w.fetched.find((f) => f.url === '/')!.init).toEqual({ cache: 'no-cache' });
    expect(w.fetched.find((f) => f.url === '/assets/Lazy-BBBBBBBB.js')!.init).toBeUndefined();
  });

  // @covers FR-01.38
  it('a file that cannot be stored fails the install and the worker does not take over', async () => {
    const w = await boot();
    w.network.set('/assets/Lazy-BBBBBBBB.js', new Response('nope', { status: 404 }));
    await expect(w.run('install', {})).rejects.toThrow(/Lazy/);
    expect(w.calls.skip).toBe(0);
  });

  // @covers FR-01.38
  it('activate deletes the caches of older builds only, then claims the open tabs', async () => {
    const w = await boot();
    await w.run('install', {});
    w.stores.set('shipwright-precache-old', new Map());
    w.stores.set('unrelated', new Map());
    await w.run('activate', {});
    expect([...w.stores.keys()].filter((n) => n !== 'unrelated')).toHaveLength(1);
    expect(w.stores.has('shipwright-precache-old')).toBe(false);
    expect(w.stores.has('unrelated')).toBe(true);
    expect(w.calls.claim).toBe(1);
  });

  // @covers FR-01.38
  it('never answers or stores an /api, WebSocket, worker or cross-origin request, nor a non-GET', async () => {
    const w = await boot();
    await w.run('install', {});
    const before = JSON.stringify([...w.stores.values()].map((s) => [...s.keys()]));
    for (const url of ['/api/projects', '/api/terminal/1/ws', '/api', '/sw.js']) {
      expect(await w.request(url)).toBeUndefined();
      expect(await w.request(url, 'navigate')).toBeUndefined();
    }
    expect(await w.request('/assets/index-AAAAAAAA.js', 'cors', 'POST')).toBeUndefined();
    expect(await w.request('/assets/index-AAAAAAAA.js?x=1')).toBeUndefined();
    expect(await w.request('/something-else.json')).toBeUndefined();
    expect(JSON.stringify([...w.stores.values()].map((s) => [...s.keys()]))).toBe(before);
    // and a visited page or any later answer adds nothing to the cache
    await w.request('/inbox', 'navigate');
    expect(JSON.stringify([...w.stores.values()].map((s) => [...s.keys()]))).toBe(before);
  });

  // @covers FR-01.38
  it('a precached file comes from the network first and from the cache only when the server cannot be reached; one that is not precached goes to the network', async () => {
    const w = await boot();
    await w.run('install', {});
    w.network.set('/assets/index-AAAAAAAA.js', new Response('server', { status: 200 }));
    expect(await (await w.request('/assets/index-AAAAAAAA.js'))!.text()).toBe('server');
    // a file the server no longer has is shown as missing, never answered from the old build's cache
    w.network.set('/assets/index-AAAAAAAA.js', new Response('gone', { status: 404 }));
    expect((await w.request('/assets/index-AAAAAAAA.js'))!.status).toBe(404);
    // offline or behind a stopped server the stored copy answers
    w.network.set('/assets/index-AAAAAAAA.js', 'fail');
    expect(await (await w.request('/assets/index-AAAAAAAA.js'))!.text()).toBe('net:/assets/index-AAAAAAAA.js');
    w.network.set('/assets/index-AAAAAAAA.js', new Response('bad gateway', { status: 502 }));
    expect(await (await w.request('/assets/index-AAAAAAAA.js'))!.text()).toBe('net:/assets/index-AAAAAAAA.js');
    expect(await w.request('/assets/Old-CCCCCCCC.js')).toBeUndefined();
  });

  // @covers FR-01.38
  it('a page comes from the network first, so an online visit runs the newest version', async () => {
    const w = await boot();
    await w.run('install', {});
    w.network.set('/inbox', new Response('<html>fresh</html>', { status: 200 }));
    expect(await (await w.request('/inbox', 'navigate'))!.text()).toBe('<html>fresh</html>');
    // an error the server itself gives (a missing file, a failed request) is shown, not hidden
    w.network.set('/inbox', new Response('x', { status: 500 }));
    expect((await w.request('/inbox', 'navigate'))!.status).toBe(500);
  });

  // @covers FR-01.38
  it('offline, or behind a stopped server, a deep link gets the stored shell', async () => {
    const w = await boot();
    await w.run('install', {});
    w.network.set('/tasks/123', 'fail');
    const offline = await (await w.request('/tasks/123', 'navigate'))!.text();
    expect(offline).toBe(SHELL_HTML.replace('</head>', MARK + '</head>')); // marked, so the page can say the server is not reachable
    w.network.set('/tasks/123', new Response('bad gateway', { status: 502 }));
    expect(await (await w.request('/tasks/123', 'navigate'))!.text()).toBe(offline);
  });

  // @covers FR-01.38
  it('asks the network once per page, keeps a real 5xx when no shell is stored, and marks nothing when online', async () => {
    const w = await boot();
    w.network.set('/inbox', new Response('<html><head></head>fresh</html>', { status: 200 }));
    w.fetched.length = 0;
    expect(await (await w.request('/inbox', 'navigate'))!.text()).not.toContain('shipwright-offline');
    expect(w.fetched.filter((f) => f.url === '/inbox')).toHaveLength(1);
    // nothing stored (not installed): the 502 itself is handed on, not replaced by an error
    w.network.set('/inbox', new Response('gateway', { status: 502 }));
    const res = (await w.request('/inbox', 'navigate'))!;
    expect(res.status).toBe(502);
    await w.run('install', {});
    w.network.set('/assets/index-AAAAAAAA.js', new Response('boom', { status: 500 }));
    expect((await w.request('/assets/index-AAAAAAAA.js'))!.status).toBe(500); // a real error of a running server is shown
  });

  // @covers FR-01.38
  it('stores answers without their transfer headers, so Safari can serve them offline', async () => {
    const w = await boot();
    w.network.set('/assets/index-AAAAAAAA.js', new Response('a', { headers: { 'content-type': 'text/javascript', 'content-encoding': 'br', 'content-length': '99' } }));
    await w.run('install', {});
    const stored = [...w.stores.values()][0]!.get('/assets/index-AAAAAAAA.js')!;
    expect(stored.headers.get('content-encoding')).toBeNull();
    expect(stored.headers.get('content-length')).toBeNull();
    expect(stored.headers.get('content-type')).toBe('text/javascript');
  });

  // @covers FR-01.38
  it('keeps the content policy of the page on the stored shell it answers offline', async () => {
    const w = await boot();
    const policy = "default-src 'self'; img-src 'self' data: blob:";
    w.network.set('/', new Response(SHELL_HTML, { headers: { 'content-type': 'text/html', 'content-security-policy': policy, 'x-dns-prefetch-control': 'off' } }));
    await w.run('install', {});
    w.network.set('/inbox', 'fail');
    const offline = (await w.request('/inbox', 'navigate'))!;
    expect(offline.headers.get('content-security-policy')).toBe(policy);
    expect(offline.headers.get('x-dns-prefetch-control')).toBe('off');
  });

  // @covers FR-01.38
  it('refuses to store a shell that comes without a content policy', async () => {
    const w = await boot();
    w.network.set('/', new Response(SHELL_HTML, { headers: { 'content-type': 'text/html' } }));
    await expect(w.run('install', {})).rejects.toThrow(/content policy/);
    expect(w.calls.skip).toBe(0);
    expect(w.stores.size).toBe(0);
  });

  // @covers FR-01.38
  it('a changed page policy gives a new cache name', async () => {
    const before = (await writeServiceWorker(dist, 'policy A')).version;
    expect((await writeServiceWorker(dist, 'policy A')).version).toBe(before);
    expect((await writeServiceWorker(dist, 'policy B')).version).not.toBe(before);
  });

  // @covers FR-01.38
  it('offline before any install there is no shell: the request fails as it would without a worker', async () => {
    const w = await boot();
    w.network.set('/x', 'fail');
    const res = await w.request('/x', 'navigate');
    expect(res!.type).toBe('error');
  });

  // @covers FR-01.38
  it('a page request for a file under /assets is left to the network (never the shell)', async () => {
    const w = await boot();
    await w.run('install', {});
    expect(await w.request('/assets/Gone-DDDDDDDD.js', 'navigate')).toBeUndefined();
  });
});
