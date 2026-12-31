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
/** What the server sends with a page to keep it from loading or looking up foreign hosts. */
const PAGE_HEADERS = ["content-security-policy", "x-dns-prefetch-control"];
/** A proxy in front of a stopped server answers these; for the app that is the same as being offline. */
const UNREACHABLE = new Set([502, 503, 504]);
/** The stored shell carries this marker when it was served because the server could not be reached (OfflineBanner reads it). */
const OFFLINE_MARK = '<meta name="shipwright-offline" content="1">';
/** At most this often a visit asks whether `/sw.js` is still served (see removeIfRetired). The timer lives in the running worker, so a worker the browser stopped while idle asks again on its next start. */
const CHECK_MS = 10 * 60 * 1000;
let checkedAt = 0;

const precached = new Set(PRECACHE.map((entry) => entry.url));

/** Never ours: the API (incl. WebSocket upgrades and the terminal), the worker script itself. */
function isExcluded(path) {
  return path === "/api" || path.startsWith("/api/") || path === "/sw.js";
}

/**
 * A stored copy without the transfer headers of the network answer: the body is already decoded, and a stale content-encoding breaks Safari.
 * The page's protective headers stay with it: the stored shell must not be a page without them.
 */
async function plain(response) {
  const headers = new Headers();
  for (const name of ["content-type", ...PAGE_HEADERS]) {
    const value = response.headers.get(name);
    if (value) headers.set(name, value);
  }
  return new Response(await response.arrayBuffer(), { status: response.status, statusText: response.statusText, headers });
}

async function precache() {
  const cache = await caches.open(CACHE);
  try {
    await Promise.all(
      PRECACHE.map(async ({ url, revalidate }) => {
        const response = await fetch(url, revalidate ? { cache: "no-cache" } : undefined);
        if (!response.ok || response.redirected) throw new Error("precache: " + url + " answered " + response.status);
        // A shell without the policy would later be served offline as an unprotected page.
        if (url === SHELL && !response.headers.get("content-security-policy")) throw new Error("precache: / came without a content policy");
        await cache.put(url, await plain(response));
      }),
    );
  } catch (error) {
    await caches.delete(CACHE); // a half-filled cache must not stay behind (the version changes with any byte of this file, so it is never the active worker's)
    throw error;
  }
}

async function dropCaches(keep) {
  for (const name of await caches.keys()) {
    if (name.startsWith(CACHE_PREFIX) && name !== keep) await caches.delete(name);
  }
}

/**
 * Removes this worker by itself when the server no longer serves it: `/sw.js` gone (404, 410) or answered with a page
 * instead of a script (a rollback to a server without the worker). An unreachable server is not a reason, and neither is
 * an answer that was redirected or did not come from `/sw.js` itself (a captive portal): the worker stays then. A
 * transient 404 removes the worker until the next visit registers it again.
 */
async function removeIfRetired(force) {
  if (!force && Date.now() - checkedAt < CHECK_MS) return;
  checkedAt = Date.now();
  let response;
  try {
    response = await fetch("/sw.js", { cache: "no-store" });
  } catch {
    return;
  }
  if (response.redirected || new URL(response.url || "/sw.js", self.location.origin).href !== self.location.origin + "/sw.js") return;
  const retired = response.status === 404 || response.status === 410 || (response.ok && !/javascript/i.test(response.headers.get("content-type") || ""));
  if (!retired) return;
  await dropCaches("");
  await self.registration.unregister();
}

async function storedShell() {
  const hit = await caches.match(SHELL, { cacheName: CACHE });
  if (!hit) return undefined;
  const html = await hit.text();
  const headers = { "content-type": "text/html; charset=UTF-8" };
  for (const name of PAGE_HEADERS) {
    const value = hit.headers.get(name);
    if (value) headers[name] = value;
  }
  return new Response(html.replace("</head>", OFFLINE_MARK + "</head>"), { status: 200, headers });
}

/** The network first; the stored shell only when the server cannot be reached. A real answer, even an error, is never replaced. */
async function answerPage(event) {
  if (event.waitUntil) event.waitUntil(removeIfRetired(false));
  let response;
  try {
    response = await fetch(event.request);
  } catch {
    response = undefined; // not reachable
  }
  if (response && !UNREACHABLE.has(response.status)) return response;
  return (await storedShell()) || response || Response.error();
}

/** Same rule for a precached file (a hashed one is mostly answered by the HTTP cache): the stored copy only when the server cannot be reached. */
async function answerFile(request, path) {
  let response;
  try {
    response = await fetch(request);
  } catch {
    response = undefined;
  }
  if (response && !UNREACHABLE.has(response.status)) return response;
  return (await caches.match(path, { cacheName: CACHE })) || response || Response.error();
}

self.addEventListener("install", (event) => {
  event.waitUntil(precache().then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    dropCaches(CACHE)
      .then(() => self.clients.claim())
      .then(() => removeIfRetired(true)),
  );
});

/** The page asks which build answers it (it tells a tab about a new version, never about the kill switch's worker). */
self.addEventListener("message", (event) => {
  if (event.data === "shipwright-sw-ping" && event.ports && event.ports[0]) event.ports[0].postMessage(VERSION);
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || isExcluded(url.pathname)) return;
  if (request.mode === "navigate") {
    if (!url.pathname.startsWith("/assets/")) event.respondWith(answerPage(event));
    return;
  }
  if (url.search === "" && precached.has(url.pathname)) event.respondWith(answerFile(request, url.pathname));
});
