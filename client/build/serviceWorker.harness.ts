/** A fake worker scope with a fake network and Cache Storage, to run the written service worker in (FR-01.38). */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

export const SHELL_HTML = '<html><head></head>shell</html>';
export const MARK = '<meta name="shipwright-offline" content="1">';
export type Entry = { url: string; revalidate: boolean };
export type FetchEvent = { request: { method: string; url: string; mode: string }; respondWith?: (p: Promise<Response> | Response) => void; waitUntil?: (p: Promise<unknown>) => void };

/** Runs the written worker in a fake worker scope with a fake network and Cache Storage. */
export async function boot(dist: string, version = 'v') {
  const source = fs.readFileSync(path.join(dist, 'sw.js'), 'utf8');
  const listeners: Record<string, (e: any) => void> = {};
  const stores = new Map<string, Map<string, Response>>();
  const network = new Map<string, Response | 'fail'>();
  const fetched: Array<{ url: string; init?: RequestInit }> = [];
  /** Per path: what the network answer says about how it arrived (a redirect, or the URL it really came from). */
  const arrived = new Map<string, { redirected?: boolean; url?: string }>();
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
    const res = r ? r.clone() : new Response('net:' + key, { status: 200 });
    for (const [k, v] of Object.entries(arrived.get(key) ?? {})) Object.defineProperty(res, k, { value: v });
    return res;
  };
  network.set('/', new Response(SHELL_HTML, { headers: { 'content-type': 'text/html', 'content-security-policy': "default-src 'self'" } }));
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
  return { message, replies, run, request, stores, network, arrived, fetched, calls, source, version };
}
