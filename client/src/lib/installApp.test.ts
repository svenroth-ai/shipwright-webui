import { afterEach, describe, expect, it, vi } from "vitest";

import {
  isAppleTouchDevice,
  isStandalone,
  promptInstall,
  readInstallMode,
  resetInstallState,
  watchInstallPrompt,
} from "./installApp";

afterEach(() => {
  resetInstallState();
  vi.restoreAllMocks();
});

function promptEvent(outcome: "accepted" | "dismissed" = "accepted") {
  const e = new Event("beforeinstallprompt", { cancelable: true });
  const prompt = vi.fn().mockResolvedValue(undefined);
  Object.assign(e, { prompt, userChoice: Promise.resolve({ outcome }) });
  return { e, prompt };
}

// @covers FR-01.38
describe("install as app", () => {
  it("recognises an iPhone, an iPad and an iPad that asks for the desktop page", () => {
    expect(isAppleTouchDevice({ userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0)", platform: "iPhone", maxTouchPoints: 5 })).toBe(true);
    expect(isAppleTouchDevice({ userAgent: "Mozilla/5.0 (iPad; CPU OS 18_0)", platform: "iPad", maxTouchPoints: 5 })).toBe(true);
    expect(isAppleTouchDevice({ userAgent: "Mozilla/5.0 (Macintosh)", platform: "MacIntel", maxTouchPoints: 5 })).toBe(true);
    expect(isAppleTouchDevice({ userAgent: "Mozilla/5.0 (Macintosh)", platform: "MacIntel", maxTouchPoints: 0 })).toBe(false);
    expect(isAppleTouchDevice({ userAgent: "Mozilla/5.0 (Windows NT 10.0)", platform: "Win32", maxTouchPoints: 0 })).toBe(false);
  });

  it("offers nothing in a browser that has no prompt and is not Apple touch", () => {
    expect(readInstallMode()).toBe("none");
  });

  it("offers the install prompt once the browser has sent it, and uses it once", async () => {
    watchInstallPrompt();
    const { e, prompt } = promptEvent();
    window.dispatchEvent(e);
    expect(e.defaultPrevented).toBe(true);
    expect(readInstallMode()).toBe("prompt");
    expect(await promptInstall()).toBe("accepted");
    expect(prompt).toHaveBeenCalledTimes(1);
    expect(readInstallMode()).toBe("none");
    expect(await promptInstall()).toBe("unavailable");
  });

  it("answers unavailable, not an unhandled rejection, when the browser refuses the prompt", async () => {
    watchInstallPrompt();
    const { e, prompt } = promptEvent();
    prompt.mockRejectedValueOnce(new Error("InvalidStateError"));
    window.dispatchEvent(e);
    await expect(promptInstall()).resolves.toBe("unavailable");
    expect(readInstallMode()).toBe("none");
  });

  it("hides the entry once the app is installed", () => {
    watchInstallPrompt();
    window.dispatchEvent(promptEvent().e);
    window.dispatchEvent(new Event("appinstalled"));
    expect(readInstallMode()).toBe("installed");
  });

  it("hides the entry when it already runs installed (display mode or Safari's flag)", () => {
    const original = window.matchMedia;
    window.matchMedia = ((q: string) => ({ matches: q === "(display-mode: standalone)" })) as typeof window.matchMedia;
    expect(isStandalone()).toBe(true);
    expect(readInstallMode()).toBe("installed");
    window.matchMedia = original;
    Object.defineProperty(window.navigator, "standalone", { value: true, configurable: true });
    expect(isStandalone()).toBe(true);
    Reflect.deleteProperty(window.navigator, "standalone");
  });

  it("on an iPhone or iPad the entry shows the steps", () => {
    vi.spyOn(window.navigator, "userAgent", "get").mockReturnValue("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0)");
    expect(readInstallMode()).toBe("steps");
  });
});
