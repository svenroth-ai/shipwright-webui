import { act } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { getToasts, dismissToast } from "./undoToast";
import { registerServiceWorker, UPDATE_CHECK_MS, UPDATE_NOTICE, WORKER_URL } from "./serviceWorker";

const flush = () => act(async () => void (await Promise.resolve()));

afterEach(() => {
  for (const t of getToasts()) dismissToast(t.id);
});

function setup(controller: object | null, isBuildWorker: (c: ServiceWorker | null) => Promise<boolean> = () => Promise.resolve(true)) {
  const handlers: Record<string, () => void> = {};
  const update = vi.fn().mockResolvedValue(undefined);
  const register = vi.fn().mockResolvedValue({ update });
  const container = {
    controller,
    register,
    addEventListener: (t: string, fn: () => void) => void (handlers[t] = fn),
  } as unknown as ServiceWorkerContainer;
  const docHandlers: Record<string, () => void> = {};
  const doc = {
    readyState: "complete" as DocumentReadyState,
    visibilityState: "visible" as DocumentVisibilityState,
    addEventListener: ((t: string, fn: () => void) => void (docHandlers[t] = fn)) as never,
  };
  const reload = vi.fn();
  let clock = 0;
  registerServiceWorker({ container, document: doc, window: { addEventListener: vi.fn(), location: { reload } } as never, now: () => clock, isBuildWorker });
  return { handlers, docHandlers, register, update, reload, doc, advance: (ms: number) => void (clock += ms) };
}

// @covers FR-01.38
describe("service worker registration", () => {
  it("registers the worker script at the root scope", async () => {
    const s = setup(null);
    await Promise.resolve();
    expect(s.register).toHaveBeenCalledWith(WORKER_URL, { scope: "/" });
  });

  it("does not call a first install an update", async () => {
    const s = setup(null);
    s.handlers.controllerchange!();
    await flush();
    expect(getToasts()).toHaveLength(0);
    // ...but the next change is one
    s.handlers.controllerchange!();
    await flush();
    expect(getToasts().map((t) => t.message)).toEqual([UPDATE_NOTICE]);
  });

  it("does not tell the tab when the kill switch's worker takes over", async () => {
    const s = setup({}, () => Promise.resolve(false));
    s.handlers.controllerchange!();
    await flush();
    expect(getToasts()).toHaveLength(0);
  });

  it("tells a tab that had a worker once, with a Reload button that reloads", async () => {
    const s = setup({});
    s.handlers.controllerchange!();
    s.handlers.controllerchange!();
    await flush();
    expect(getToasts()).toHaveLength(1);
    const toast = getToasts()[0]!;
    expect(toast.onUndo).toBeUndefined();
    expect(toast.action?.label).toBe("Reload");
    expect(s.reload).not.toHaveBeenCalled(); // nothing reloads by itself
    act(() => toast.action!.run());
    expect(s.reload).toHaveBeenCalledTimes(1);
  });

  it("asks for a newer worker when the tab comes back, at most every ten minutes", async () => {
    const s = setup({});
    await Promise.resolve();
    await Promise.resolve();
    s.docHandlers.visibilitychange!();
    expect(s.update).not.toHaveBeenCalled();
    s.advance(UPDATE_CHECK_MS);
    s.docHandlers.visibilitychange!();
    expect(s.update).toHaveBeenCalledTimes(1);
    s.advance(1000);
    s.docHandlers.visibilitychange!();
    expect(s.update).toHaveBeenCalledTimes(1);
  });

  it("does nothing without service worker support", () => {
    vi.stubGlobal("navigator", { ...navigator, serviceWorker: undefined });
    try {
      expect(() => registerServiceWorker()).not.toThrow();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
