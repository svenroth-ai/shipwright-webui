/*
 * Registers the service worker of the production build (FR-01.38, unit pwa; the worker itself is
 * client/build/sw-template.js). Only over HTTPS or localhost, only in a production build: `vite dev` never
 * registers one.
 *
 * Updating: the browser compares `/sw.js` (always revalidated) on every visit; a new worker installs and takes
 * over at once (it does not wait, see the template). The page that was open at that moment is told ONCE that a
 * newer version is ready and may reload; nothing reloads by itself, so typed text is never lost. A tab that
 * reaches for a screen of an older build reloads itself once through lazyPage.ts; the new worker serves the new
 * shell to that reload. A tab left open for hours asks for a newer worker whenever it becomes visible again.
 */
import { showNotice } from "./undoToast";

export const WORKER_URL = "/sw.js";
export const UPDATE_NOTICE = "A new version of the app is ready.";
/** The notice stays long enough to be read; hovering or focusing it holds it. */
export const UPDATE_NOTICE_MS = 30_000;
/** A tab that comes back to the front asks for a newer worker at most this often. */
export const UPDATE_CHECK_MS = 10 * 60_000;

export interface WorkerHost {
  container: ServiceWorkerContainer;
  document: Pick<Document, "addEventListener" | "visibilityState" | "readyState">;
  window: Pick<Window, "addEventListener" | "location">;
  now: () => number;
  /** Whether this controller is a worker of the build (it answers the ping), not the kill switch's worker. */
  isBuildWorker: (controller: ServiceWorker | null) => Promise<boolean>;
}

/** The worker of the build answers this message with its version; the kill switch's worker does not. */
export const PING = "shipwright-sw-ping";
const PING_TIMEOUT_MS = 2000;

function askWorker(controller: ServiceWorker | null): Promise<boolean> {
  if (!controller || typeof MessageChannel === "undefined") return Promise.resolve(false);
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    const timer = setTimeout(() => resolve(false), PING_TIMEOUT_MS);
    channel.port1.onmessage = () => {
      clearTimeout(timer);
      resolve(true);
    };
    controller.postMessage(PING, [channel.port2]);
  });
}

export function registerServiceWorker(host?: Partial<WorkerHost>): void {
  const container = host?.container ?? (typeof navigator !== "undefined" ? navigator.serviceWorker : undefined);
  if (!container) return;
  const doc = host?.document ?? document;
  const win = host?.window ?? window;
  const now = host?.now ?? Date.now;
  const isBuildWorker = host?.isBuildWorker ?? askWorker;

  let hadController = Boolean(container.controller);
  let told = false;
  container.addEventListener("controllerchange", () => {
    if (!hadController) {
      hadController = true; // the first worker taking over a page that had none is not an update
      return;
    }
    if (told) return;
    // the kill switch's worker also takes over a tab; that is a removal, not a new version
    void isBuildWorker(container.controller).then((isBuild) => {
      if (!isBuild || told) return;
      told = true;
      showNotice(UPDATE_NOTICE, {
        duration: UPDATE_NOTICE_MS,
        action: { label: "Reload", run: () => win.location.reload() },
      });
    });
  });

  const start = () => {
    container
      .register(WORKER_URL, { scope: "/" })
      .then((registration) => {
        let checked = now();
        doc.addEventListener("visibilitychange", () => {
          if (doc.visibilityState !== "visible" || now() - checked < UPDATE_CHECK_MS) return;
          checked = now();
          registration.update().catch(() => {});
        });
      })
      .catch(() => {}); // no worker is not an error for the app: it runs as it always did
  };
  if (doc.readyState === "complete") start();
  else win.addEventListener("load", start, { once: true } as AddEventListenerOptions);
}

/** Registers in a production build on a secure origin; the one call main.tsx makes. */
export function startServiceWorker(): void {
  if (!import.meta.env.PROD || typeof window === "undefined" || !window.isSecureContext) return;
  registerServiceWorker();
}
