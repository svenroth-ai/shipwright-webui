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

const SHELL_HTML = '<html><head></head>shell</html>';
const MARK = '<meta name="shipwright-offline" content="1">';
type Entry = { url: string; revalidate: boolean };
type FetchEvent = { request: { method: string; url: string; mode: string }; respondWith?: (p: Promise<Response> | Response) => void; waitUntil?: (p: Promise<unknown>) => void };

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
  const calls = { skip: 0, claim: 0, unregister: 0 };
  const scope = {
    location: { origin: 'https://app.test' },
    registration: { unregister: async () => void calls.unregister++ },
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
  network.set('/', new Response(SHELL_HTML, { headers: { 'content-type': 'text/html' } }));
  network.set('/sw.js', new Response('//', { headers: { 'content-type': 'text/javascript' } }));
  vm.runInNewContext(source, { self: scope, caches: cacheApi, fetch: fetchFn, Response, URL, Headers, Date });
  const run = async (name: string, e: any) => {
    let p: unknown = Promise.resolve();
    e.waitUntil = (x: unknown) => void (p = x);
    listeners[name]!(e);
    await p;
  };
  const pending: Array<Promise<unknown>> = [];
  const replies: unknown[] = [];
  const request = async (url: string, mode = 'cors', method = 'GET') => {
    let answered: Promise<Response> | Response | undefined;
    const e: FetchEvent = {
      request: { method, url: 'https://app.test' + url, mode },
      respondWith: (x) => void (answered = x),
      waitUntil: (x) => void pending.push(x),
    };
    listeners.fetch!(e);
    const res = answered ? await answered : undefined;
    await Promise.all(pending.splice(0));
    return res;
  };
  const message = (data: unknown) => {
    const port = { postMessage: (v: unknown) => void replies.push(v) };
    listeners.message!({ data, ports: [port] });
  };
  return { message, replies, run, request, stores, network, fetched, calls, source, version };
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
  it('answers the page that asks which build it is, so the kill switch is never called a new version', async () => {
    const w = await boot();
    w.message('shipwright-sw-ping');
    expect(w.replies).toHaveLength(1);
    expect(String(w.replies[0])).toMatch(/^[0-9a-f]{16}$/);
    w.message('something else');
    expect(w.replies).toHaveLength(1);
  });

  describe('removing itself when the server no longer serves it', () => {
    const goneCases: Array<[string, Response]> = [
      ['a 404', new Response('Not found', { status: 404 })],
      ['a 410', new Response('gone', { status: 410 })],
      ['the page instead of a script (a server without the worker)', new Response('<html></html>', { headers: { 'content-type': 'text/html' } })],
    ];
    for (const [name, answer] of goneCases) {
      // @covers FR-01.38
      it(`deletes its caches and unregisters on activation when /sw.js is ${name}`, async () => {
        const w = await boot();
        await w.run('install', {});
        w.stores.set('unrelated', new Map());
        w.network.set('/sw.js', answer);
        await w.run('activate', {});
        expect(w.calls.unregister).toBe(1);
        expect([...w.stores.keys()]).toEqual(['unrelated']);
        expect(w.fetched.filter((f) => f.url === '/sw.js').every((f) => (f.init as RequestInit).cache === 'no-store')).toBe(true);
      });
    }

    // @covers FR-01.38
    it('stays when the script is served, or the server cannot be reached', async () => {
      for (const answer of [new Response('//', { headers: { 'content-type': 'application/javascript' } }), new Response('bad gateway', { status: 502 }), 'fail' as const]) {
        const w = await boot();
        await w.run('install', {});
        w.network.set('/sw.js', answer);
        await w.run('activate', {});
        expect(w.calls.unregister).toBe(0);
        expect(w.stores.size).toBe(1);
      }
    });

    // @covers FR-01.38
    it('also checks on a visit, at most every ten minutes', async () => {
      const w = await boot();
      await w.run('install', {});
      w.network.set('/sw.js', new Response('Not found', { status: 404 }));
      w.fetched.length = 0;
      await w.request('/inbox', 'navigate');
      expect(w.calls.unregister).toBe(1);
      w.calls.unregister = 0;
      await w.request('/inbox', 'navigate');
      expect(w.fetched.filter((f) => f.url === '/sw.js')).toHaveLength(1);
      expect(w.calls.unregister).toBe(0);
    });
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
