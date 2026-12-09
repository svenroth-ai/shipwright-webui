/*
 * A small reverse proxy in front of the isolated stack (FR-01.38, unit pwa), on its own 127.0.0.1 port so it is its own
 * origin with its own service worker scope. It forwards everything to the stack and lets a test answer chosen
 * paths itself: a different `/sw.js` (a new build, the kill switch), or a missing file. Playwright cannot route a
 * service worker's script updates without an experimental flag, and a proxy needs none.
 */
import http, { type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

export type Override = (upstream: { status: number; headers: Record<string, string>; body: Buffer }) => { status?: number; headers?: Record<string, string>; body?: string | Buffer };

export interface SwProxy {
  url: string;
  /** Answer `path` from the stack through `fn`; `undefined` removes the override. */
  override(path: string, fn: Override | undefined): void;
  /** How often each path was asked for. */
  hits: Map<string, number>;
  close(): Promise<void>;
}

async function readBody(req: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  return Buffer.concat(chunks);
}

export async function startSwProxy(upstream: string): Promise<SwProxy> {
  const target = new URL(upstream);
  const overrides = new Map<string, Override>();
  const hits = new Map<string, number>();

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? "/", upstream);
    hits.set(url.pathname, (hits.get(url.pathname) ?? 0) + 1);
    const headers: Record<string, string> = {};
    for (const [k, v] of Object.entries(req.headers)) {
      if (typeof v === "string" && !/^(host|connection|accept-encoding|origin|referer|content-length)$/i.test(k)) headers[k] = v;
    }
    headers.host = target.host; // the stack sees its own origin
    const method = req.method ?? "GET";
    const raw = method === "GET" || method === "HEAD" ? undefined : await readBody(req);
    const body = raw ? new Uint8Array(raw) : undefined;
    const up = await fetch(url, { method, headers, body, redirect: "manual" });
    const upBody = Buffer.from(await up.arrayBuffer());
    const upHeaders: Record<string, string> = {};
    up.headers.forEach((v, k) => {
      if (!/^(content-encoding|content-length|transfer-encoding|connection)$/i.test(k)) upHeaders[k] = v;
    });
    const o = overrides.get(url.pathname)?.({ status: up.status, headers: upHeaders, body: upBody });
    const out = Buffer.from(o?.body ?? upBody);
    res.writeHead(o?.status ?? up.status, { ...upHeaders, ...(o?.headers ?? {}), "content-length": String(out.length) });
    res.end(method === "HEAD" ? undefined : out);
  }

  const server = http.createServer((req, res) => {
    handle(req, res).catch(() => {
      res.writeHead(502);
      res.end();
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as AddressInfo).port;
  return {
    url: `http://127.0.0.1:${port}`,
    override: (path, fn) => void (fn ? overrides.set(path, fn) : overrides.delete(path)),
    hits,
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
}
