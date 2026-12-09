/** The worker's ping answer and its self-removal when the server no longer serves it (FR-01.38, unit pwa). */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
// @ts-expect-error plain .mjs build helper without type declarations
import { writeServiceWorker } from './serviceWorker.mjs';
import { boot as bootIn, SHELL_HTML } from './serviceWorker.harness';

let dist: string;
const boot = (version?: string) => bootIn(dist, version);
beforeEach(async () => {
  dist = fs.mkdtempSync(path.join(os.tmpdir(), 'sw-retire-'));
  fs.writeFileSync(path.join(dist, 'index.html'), SHELL_HTML);
  await writeServiceWorker(dist);
});
afterEach(() => fs.rmSync(dist, { recursive: true, force: true }));

describe('the worker, pinged and retired', () => {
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

    // @covers FR-01.38
    it('stays when the answer was redirected or did not come from /sw.js itself (a captive portal)', async () => {
      const portal = () => new Response('<html>log in</html>', { headers: { 'content-type': 'text/html' } });
      for (const how of [{ redirected: true, url: 'https://app.test/sw.js' }, { redirected: false, url: 'https://portal.test/login' }, { redirected: true, url: 'https://app.test/login' }, { redirected: false, url: 'https://portal.test/sw.js' }]) {
        const w = await boot();
        await w.run('install', {});
        w.network.set('/sw.js', portal());
        w.arrived.set('/sw.js', how);
        await w.run('activate', {});
        expect(w.calls.unregister).toBe(0);
        expect(w.stores.size).toBe(1);
      }
    });
  });
});
