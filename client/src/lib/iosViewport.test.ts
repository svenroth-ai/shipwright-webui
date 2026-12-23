import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { holdIosZoom, useIosFocusZoomGuard, withMaximumScaleOne } from "./iosViewport";

const BASE = "width=device-width, initial-scale=1.0, viewport-fit=cover,interactive-widget=resizes-content";
const LIMITED = "width=device-width, initial-scale=1.0, viewport-fit=cover, interactive-widget=resizes-content, maximum-scale=1";
const nav = (userAgent: string, platform = "Win32", maxTouchPoints = 0) => ({ userAgent, platform, maxTouchPoints });
const IPHONE = nav("Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X)", "iPhone", 5);
const IPAD = nav("Mozilla/5.0 (iPad; CPU OS 17_4 like Mac OS X)", "iPad", 5);
/** iPadOS asks for the desktop page and says Macintosh. */
const IPADOS = nav("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15", "MacIntel", 5);
const MAC = nav("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", "MacIntel", 0);
const ANDROID = nav("Mozilla/5.0 (Linux; Android 14; Pixel Tablet)", "Linux armv8l", 5);
const WINDOWS_TOUCH = nav("Mozilla/5.0 (Windows NT 10.0; Win64; x64)", "Win32", 10);

let meta: HTMLMetaElement;
const content = () => meta.getAttribute("content");
const root = document.documentElement;

beforeEach(() => {
  meta = document.createElement("meta");
  meta.name = "viewport";
  meta.content = BASE;
  document.head.appendChild(meta);
  Object.assign(root.dataset, { input: "touch", width: "medium" });
});
afterEach(() => {
  meta.remove();
  for (const key of ["input", "width", "screen"]) delete root.dataset[key];
  vi.unstubAllGlobals();
});

describe("iOS focus-zoom guard of the viewport meta", () => {
  // @covers FR-01.86
  it("keeps every other directive and never a second maximum-scale", () => {
    expect(withMaximumScaleOne(BASE)).toBe(LIMITED);
    expect(withMaximumScaleOne(LIMITED)).toBe(LIMITED);
    expect(withMaximumScaleOne("width=device-width, maximum-scale=5")).toBe("width=device-width, maximum-scale=1");
    expect(withMaximumScaleOne(BASE)).not.toMatch(/user-scalable/);
  });

  // @covers FR-01.86
  it("limits on an iPad, also one that says Macintosh, and restores the former string byte for byte", () => {
    for (const device of [IPAD, IPADOS]) {
      const release = holdIosZoom(document, device);
      expect(content()).toBe(LIMITED);
      release();
      expect(content()).toBe(BASE);
    }
  });

  // @covers FR-01.86
  it("never touches the meta on a Mac, Android, Windows touch, or a phone", () => {
    const write = vi.spyOn(meta, "setAttribute");
    for (const device of [MAC, ANDROID, WINDOWS_TOUCH]) holdIosZoom(document, device)();
    root.dataset.width = "compact";
    holdIosZoom(document, IPHONE)();
    root.dataset.width = "medium";
    root.dataset.screen = "phone";
    holdIosZoom(document, IPHONE)();
    expect(write).not.toHaveBeenCalled();
  });

  // @covers FR-01.86
  it("leaves no limit behind after two fields, in either release order, or a double release", () => {
    const first = holdIosZoom(document, IPAD);
    const second = holdIosZoom(document, IPAD);
    first();
    first();
    expect(content()).toBe(LIMITED);
    second();
    expect(content()).toBe(BASE);
  });

  // @covers FR-01.86
  it("the hook holds from focus to blur, and releases when unmounted while focused", () => {
    vi.stubGlobal("navigator", IPADOS);
    const one = renderHook(() => useIosFocusZoomGuard());
    one.result.current.onFocus();
    one.result.current.onFocus();
    expect(content()).toBe(LIMITED);
    one.result.current.onBlur();
    expect(content()).toBe(BASE);
    one.result.current.onFocus();
    one.unmount();
    expect(content()).toBe(BASE);
    const again = renderHook(() => useIosFocusZoomGuard());
    again.result.current.onFocus();
    again.result.current.onBlur();
    expect(content()).toBe(BASE);
  });

  // @covers FR-01.86
  it("releases the limit when a focused field's window becomes compact, without a blur", async () => {
    vi.stubGlobal("navigator", IPADOS);
    const hook = renderHook(() => useIosFocusZoomGuard());
    hook.result.current.onFocus();
    expect(content()).toBe(LIMITED);
    root.dataset.width = "compact";
    await vi.waitFor(() => expect(content()).toBe(BASE));
    hook.result.current.onBlur();
    expect(content()).toBe(BASE);
  });

  // @covers FR-01.86
  it("applies the limit when a field focused in a compact window becomes tablet wide, without a blur", async () => {
    vi.stubGlobal("navigator", IPADOS);
    root.dataset.width = "compact";
    const hook = renderHook(() => useIosFocusZoomGuard());
    hook.result.current.onFocus();
    expect(content()).toBe(BASE);
    root.dataset.width = "medium";
    await vi.waitFor(() => expect(content()).toBe(LIMITED));
    hook.result.current.onBlur();
    expect(content()).toBe(BASE);
    // after the blur the scope is no longer followed
    root.dataset.width = "compact";
    root.dataset.width = "medium";
    await Promise.resolve();
    expect(content()).toBe(BASE);
  });
});
