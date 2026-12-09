/*
 * The Command Center's service worker (FR-01.38, unit pwa). Written by
 * build/serviceWorker.mjs into `dist/sw.js` with the two constants below filled in.
 *
 * What it does, and nothing more:
 * - install: downloads every versioned static file of this build (every lazy chunk, the fonts, the icons) and the
 *   shell `/` into ONE cache named after the build. A file that cannot be fetched fails the install: the old worker
 *   keeps serving, the next visit tries again.
 * - activate: deletes the caches of older builds and takes over open tabs. A new worker does not wait: the next visit
 *   uses the new precache and the new offline shell, and the old cache goes without waiting for every tab to close.
 *   A tab that reloads itself after a lost chunk (src/lib/lazyPage.ts) reaches the new shell because pages are
 *   answered network-first, not because of this.
 * - fetch: a page (navigation) is answered by the NETWORK first and only falls back to the stored shell when the
 *   server cannot be reached, so a visit online always runs the newest version. A precached file is answered the same way (network first, so a tab that
 *   was open across a new build reaches for its screen files on the server and, when they are gone, reloads itself
 *   once via lazyPage.ts), with the stored copy as the fallback. Every other request is left alone: `/api`,
 *   WebSocket and terminal traffic are never touched, and nothing is ever added to a cache after the install. No user data is stored.
 */
const VERSION = "__VERSION__";
const PRECACHE = __PRECACHE__;

const CACHE_PREFIX = "shipwright-precache-";
const CACHE = CACHE_PREFIX + VERSION;
const SHELL = "/";
/** A proxy in front of a stopped server answers these; for the app that is the same as being offline. */
const UNREACHABLE = new Set([502, 503, 504]);

const precached = new Set(PRECACHE.map((entry) => entry.url));

/** Never ours: the API (incl. WebSocket upgrades and the terminal), the worker script itself. */
function isExcluded(path) {
  return path === "/api" || path.startsWith("/api/") || path === "/sw.js";
}

async function precache() {
  const cache = await caches.open(CACHE);
  try {
    await Promise.all(
      PRECACHE.map(async ({ url, revalidate }) => {
        const response = await fetch(url, revalidate ? { cache: "reload" } : undefined);
        if (!response.ok || response.redirected) throw new Error("precache: " + url + " answered " + response.status);
        await cache.put(url, response);
      }),
    );
  } catch (error) {
    await caches.delete(CACHE); // a half-filled cache must not stay behind
    throw error;
  }
}

async function dropOldCaches() {
  for (const name of await caches.keys()) {
    if (name.startsWith(CACHE_PREFIX) && name !== CACHE) await caches.delete(name);
  }
}

async function answerPage(request) {
  try {
    const response = await fetch(request);
    if (!UNREACHABLE.has(response.status)) return response;
  } catch {
    /* server not reachable: fall through to the stored shell */
  }
  return (await caches.match(SHELL, { cacheName: CACHE })) || Response.error();
}

/** Same rule as a page: the network first (a hashed file is mostly answered by the HTTP cache), the stored copy only when the server cannot be reached. */
async function answerFile(request, path) {
  try {
    const response = await fetch(request);
    if (!UNREACHABLE.has(response.status)) return response;
  } catch {
    /* server not reachable: fall through to the stored copy */
  }
  return (await caches.match(path, { cacheName: CACHE })) || fetch(request);
}

self.addEventListener("install", (event) => {
  event.waitUntil(precache().then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(dropOldCaches().then(() => self.clients.claim()));
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || isExcluded(url.pathname)) return;
  if (request.mode === "navigate") {
    if (!url.pathname.startsWith("/assets/")) event.respondWith(answerPage(request));
    return;
  }
  if (url.search === "" && precached.has(url.pathname)) event.respondWith(answerFile(request, url.pathname));
});
