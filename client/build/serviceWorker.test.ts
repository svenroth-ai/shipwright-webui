import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
// @ts-expect-error plain .mjs build helper without type declarations
import { listPrecache, writeServiceWorker, versionOf } from './serviceWorker.mjs';

let dist: string;
const put = (rel: string, data: string) => {
  const p = path.join(dist, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, data);
};
beforeEach(() => {
  dist = fs.mkdtempSync(path.join(os.tmpdir(), 'sw-build-'));
  put('index.html', '<html>shell</html>');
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

type Entry = { url: string; revalidate: boolean };
type FetchEvent = { request: { method: string; url: string; mode: string }; respondWith?: (p: Promise<Response> | Response) => void };

/** Runs the written worker in a fake worker scope with a fake network and Cache Storage. */
async function boot(version = 'v') {
  const source = fs.readFileSync(path.join(dist, 'sw.js'), 'utf8');
  const listeners: Record<string, (e: any) => void> = {};
  const stores = new Map<string, Map<string, Response>>();
  const network = new Map<string, Response | 'fail'>();
  const fetched: Array<{ url: string; init?: RequestInit }> = [];
  const cacheApi = {
    open: async (name: string) => {
      const store = stores.get(name) ?? new Map();
      stores.set(name, store);
      return { put: async (url: string, res: Response) => void store.set(url, res) };
    },
    keys: async () => [...stores.keys()],
    delete: async (n: string) => stores.delete(n),
    match: async (url: string, opts: { cacheName: string }) => stores.get(opts.cacheName)?.get(url)?.clone(),
  };
  const calls = { skip: 0, claim: 0 };
  const scope = {
    location: { origin: 'https://app.test' },
    addEventListener: (t: string, fn: (e: any) => void) => void (listeners[t] = fn),
    skipWaiting: () => void calls.skip++,
    clients: { claim: async () => void calls.claim++ },
  };
  const fetchFn = async (input: string | { url: string }, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input.url;
    const key = new URL(url, 'https://app.test').pathname;
    fetched.push({ url: key, init });
    const r = network.get(key);
    if (r === 'fail') throw new TypeError('offline');
    return r ? r.clone() : new Response('net:' + key, { status: 200 });
  };
  vm.runInNewContext(source, { self: scope, caches: cacheApi, fetch: fetchFn, Response, URL });
  const run = async (name: string, e: any) => {
    let p: unknown = Promise.resolve();
    e.waitUntil = (x: unknown) => void (p = x);
    listeners[name]!(e);
    await p;
  };
  const request = async (url: string, mode = 'cors', method = 'GET') => {
    let answered: Promise<Response> | Response | undefined;
    const e: FetchEvent = { request: { method, url: 'https://app.test' + url, mode }, respondWith: (x) => void (answered = x) };
    listeners.fetch!(e);
    return answered ? await answered : undefined;
  };
  return { run, request, stores, network, fetched, calls, source, version };
}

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
    expect(w.fetched.find((f) => f.url === '/')!.init).toEqual({ cache: 'reload' });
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
    expect(await (await w.request('/tasks/123', 'navigate'))!.text()).toBe('net:/');
    w.network.set('/tasks/123', new Response('bad gateway', { status: 502 }));
    expect(await (await w.request('/tasks/123', 'navigate'))!.text()).toBe('net:/');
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
