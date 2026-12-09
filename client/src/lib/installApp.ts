/*
 * Installing the Command Center as an app (FR-01.38, unit pwa).
 *
 * Chromium browsers hand the page a one-shot install prompt (`beforeinstallprompt`); it must be caught before
 * the page has rendered, so `watchInstallPrompt()` runs at startup. iPhone and iPad have no prompt: the entry
 * shows the Share, "Add to Home Screen" steps instead. Already running as an installed app, or a browser that
 * offers neither: no entry at all.
 */
import { useSyncExternalStore } from "react";

type PromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

/** What the install entry does: `prompt` asks the browser, `steps` shows the iOS steps, the rest hide it. */
export type InstallMode = "installed" | "prompt" | "steps" | "none";

let deferred: PromptEvent | null = null;
let installedNow = false;
let watching = false;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());

/** iPhone, iPod and iPad (an iPad asks for the desktop page and says "Macintosh", but has a touch screen). */
export function isAppleTouchDevice(nav: Pick<Navigator, "userAgent" | "platform" | "maxTouchPoints"> = navigator): boolean {
  if (/iPhone|iPad|iPod/.test(nav.userAgent)) return true;
  return nav.platform === "MacIntel" && nav.maxTouchPoints > 1;
}

/** Running as an installed app: the display mode, or Safari's own flag on iOS. */
export function isStandalone(win: Window = window): boolean {
  if ((win.navigator as Navigator & { standalone?: boolean }).standalone === true) return true;
  return typeof win.matchMedia === "function" && win.matchMedia("(display-mode: standalone)").matches;
}

export function readInstallMode(): InstallMode {
  if (installedNow || isStandalone()) return "installed";
  if (deferred) return "prompt";
  return isAppleTouchDevice() ? "steps" : "none";
}

export function watchInstallPrompt(win: Window = window): void {
  if (watching) return;
  watching = true;
  win.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault(); // keep the browser's own mini-bar away; the entry in More / Settings is the way in
    deferred = e as PromptEvent;
    notify();
  });
  win.addEventListener("appinstalled", () => {
    deferred = null;
    installedNow = true;
    notify();
  });
}

/** Asks the browser to install. The prompt can be used once, whatever the answer. */
export async function promptInstall(): Promise<"accepted" | "dismissed" | "unavailable"> {
  const event = deferred;
  if (!event) return "unavailable";
  deferred = null;
  notify();
  try {
    await event.prompt();
    return (await event.userChoice).outcome;
  } catch {
    return "unavailable"; // the browser refused (no user gesture, used before): nothing to show, the entry is gone
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useInstallMode(): InstallMode {
  return useSyncExternalStore(subscribe, readInstallMode, () => "none" as const);
}

/** Test seam: forget everything caught so far. */
export function resetInstallState(): void {
  deferred = null;
  installedNow = false;
  watching = false;
  notify();
}
