/*
 * lazyPage — React.lazy for a route's page, plus stale-tab recovery
 * (iterate-2026-12-07-frontend-delivery-performance, FR-01.38).
 *
 * A tab opened before an update still points at chunk file names the server no
 * longer has. When the dynamic import of a SCREEN fails to LOAD (the browser's
 * fetch error, not an error thrown while the module runs), the tab reloads
 * itself once to pick up the new shell. A tab-wide cooldown (timestamp in
 * sessionStorage) stops loops: a second load failure within 30 s, on any
 * screen, is rethrown to the route's error element. If the cooldown cannot be
 * stored, nothing reloads. Only route pages go through here; parts inside a
 * screen (terminal, editor, diagram) never reload the tab.
 */
import { lazy, type ComponentType } from 'react';

export const CHUNK_RELOAD_KEY = 'shipwright:chunk-reload-at';
export const CHUNK_RELOAD_COOLDOWN_MS = 30_000;
/** After a reload was started, wait this long, then give up and show the error (e.g. the operator chose "Stay" on a beforeunload prompt). */
export const RELOAD_STALL_MS = 10_000;
/** How long the shell probe may take before it counts as "server not reachable". */
export const SHELL_PROBE_TIMEOUT_MS = 5_000;

// Chromium: "Failed to fetch dynamically imported module: <url>"
// Firefox:  "error loading dynamically imported module: <url>"
// WebKit:   "Importing a module script failed."
// Vite's preload helper: "Unable to preload CSS for <url>"
const LOAD_FAILURE =
  /failed to fetch dynamically imported module|error loading dynamically imported module|importing a module script failed|unable to preload css/i;

export function isChunkLoadError(err: unknown): boolean {
  return err instanceof Error && LOAD_FAILURE.test(err.message);
}

/**
 * A chunk-load failure reads the same whether the file is gone (stale tab) or the server is down / the
 * shell is missing. Reloading in the second case would strand the tab on a connection error or a JSON
 * 404 (fatal in an iOS home-screen app), so probe first: only a reachable HTML shell justifies a reload.
 */
export async function shellReachable(): Promise<boolean> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SHELL_PROBE_TIMEOUT_MS);
  try {
    const res = await fetch('/', { method: 'HEAD', cache: 'no-store', signal: controller.signal });
    return res.ok && /text\/html/i.test(res.headers.get('content-type') ?? '');
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

/** Reloads the tab unless one happened within the cooldown. Returns true when a reload was started. */
export function reloadOnce(now: number = Date.now()): boolean {
  try {
    const last = Number(sessionStorage.getItem(CHUNK_RELOAD_KEY));
    if (Number.isFinite(last) && last > 0 && Math.abs(now - last) < CHUNK_RELOAD_COOLDOWN_MS) return false;
    sessionStorage.setItem(CHUNK_RELOAD_KEY, String(now));
    if (sessionStorage.getItem(CHUNK_RELOAD_KEY) !== String(now)) return false;
  } catch {
    return false; // storage unavailable: cannot bound the loop, so never reload
  }
  window.location.reload();
  return true;
}

/** The loader behind `lazyPage`; exported so the reload / stall behaviour is unit-testable. */
export function loadPage<T>(importer: () => Promise<T>): Promise<T> {
  return importer().catch(async (err: unknown) => {
    // A reload is under way: stay suspended instead of flashing the error screen. If the
    // reload is cancelled (beforeunload prompt, "Stay"), the page is still here after
    // RELOAD_STALL_MS: end on the route's error element with the original error.
    // Shell not reachable (or not HTML): rethrow at once, without consuming the cooldown, so the
    // route's error element shows inside the live shell and its Reload works once the server is back.
    if (isChunkLoadError(err) && (await shellReachable()) && reloadOnce()) {
      return new Promise<never>((_, reject) => setTimeout(() => reject(err), RELOAD_STALL_MS));
    }
    throw err;
  });
}

export function lazyPage<T extends ComponentType<any>>( // eslint-disable-line @typescript-eslint/no-explicit-any
  importer: () => Promise<{ default: T }>,
) {
  return lazy(() => loadPage(importer));
}
