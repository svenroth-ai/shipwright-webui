/*
 * Writes `dist/sw.js` (FR-01.38, unit pwa): build/sw-template.js with the precache list of THIS build and a version
 * that changes whenever any precached byte does. Runs on the staging folder before the delivery gates, so the
 * worker is precompressed, hashed into the same promote step and never half-written next to a rejected build.
 *
 * Precached: every file under dist except the compressed siblings, dot files, the worker itself, `index.html`
 * (stored as the shell `/`) and the splash images (iOS reads those from the network when the app starts).
 * Files under `/assets/` carry a content hash in their name; the others (icons, manifest, backdrops) are fetched
 * past the HTTP cache so a changed icon is never stored stale.
 */
import { createHash } from 'node:crypto';
import { promises as fsp } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { listFiles } from './precompress.mjs';

export const SW_NAME = 'sw.js';
const TEMPLATE = path.join(path.dirname(fileURLToPath(import.meta.url)), 'sw-template.js');
const SKIP = /\.(br|gz|map)$/;

/** The precache entries of a built folder: `{ url, revalidate, hash }`, sorted, plus the shell. */
export async function listPrecache(distDir) {
  const entries = [];
  for (const file of await listFiles(distDir)) {
    const rel = path.relative(distDir, file).split(path.sep).join('/');
    if (SKIP.test(rel) || rel === SW_NAME || rel.split('/').some((seg) => seg.startsWith('.'))) continue;
    if (rel.startsWith('splash/') || rel === 'api' || rel.startsWith('api/')) continue; // the worker never answers /api, so it never stores it
    const hash = createHash('sha256').update(await fsp.readFile(file)).digest('hex');
    if (rel === 'index.html') entries.push({ url: '/', revalidate: true, hash });
    else entries.push({ url: `/${rel}`, revalidate: !rel.startsWith('assets/'), hash });
  }
  return entries.sort((a, b) => (a.url < b.url ? -1 : a.url > b.url ? 1 : 0));
}

export function versionOf(entries, template = '', policy = '') {
  const h = createHash('sha256');
  h.update(`${template}\0`); // any byte of the worker's own code gives a new cache name too
  h.update(`${policy}\0`); // the stored shell keeps its headers, so changed headers need a new cache
  for (const e of entries) h.update(`${e.url}\0${e.hash}\0`);
  return h.digest('hex').slice(0, 16);
}

export function renderServiceWorker(template, entries, policy = '') {
  const list = entries.map(({ url, revalidate }) => ({ url, revalidate }));
  return template
    .replace('__VERSION__', () => versionOf(entries, template, policy))
    .replace('__PRECACHE__', () => JSON.stringify(list, null, 1));
}

export async function writeServiceWorker(distDir, policy = '') {
  const entries = await listPrecache(distDir);
  if (!entries.some((e) => e.url === '/')) throw new Error(`service worker: ${path.join(distDir, 'index.html')} not found`);
  const template = await fsp.readFile(TEMPLATE, 'utf8');
  const source = renderServiceWorker(template, entries, policy);
  await fsp.writeFile(path.join(distDir, SW_NAME), source);
  return { version: versionOf(entries, template, policy), entries };
}
