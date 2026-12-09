/*
 * Kill switch for the client's service worker (FR-01.38, unit pwa).
 *
 * With `SHIPWRIGHT_SW_KILL=1` in the server's environment, `/sw.js` answers with the script below instead of the
 * build's worker. A browser that has the real worker installed checks `/sw.js` on its next visit, installs this one,
 * which deletes every cache the worker made, unregisters itself and leaves the page to the network. It has no
 * fetch handler, so while it lives nothing is answered from a cache. Remove the variable once the stragglers are
 * clean (the page registers `/sw.js` on every visit, so a still-set switch installs and removes this script each time).
 * Documented in docs/guide.md (environment variables).
 */
export const KILL_ENV = "SHIPWRIGHT_SW_KILL";
/** Cache names the build's worker creates start with this (client/build/sw-template.js). */
export const CACHE_PREFIX = "shipwright-precache-";

export function isServiceWorkerKilled(env: NodeJS.ProcessEnv = process.env): boolean {
  return /^(1|true|yes|on)$/i.test((env[KILL_ENV] ?? "").trim());
}

export const KILL_WORKER_SOURCE = `/* Shipwright service worker kill switch: removes the worker and its caches. */
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys()) {
        if (name.startsWith(${JSON.stringify(CACHE_PREFIX)})) await caches.delete(name);
      }
      await self.registration.unregister();
    })(),
  );
});
`;
