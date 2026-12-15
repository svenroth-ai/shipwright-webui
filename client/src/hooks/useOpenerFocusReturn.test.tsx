/** @covers FR-01.38 */
import { describe, expect, it } from "vitest";
import { renderHook } from "@testing-library/react";
import { useOpenerFocusReturn } from "./useOpenerFocusReturn";

describe("useOpenerFocusReturn", () => {
  // @covers FR-01.38
  it("gives focus back to the control that was focused when the dialog opened", () => {
    document.body.innerHTML = `<button id="opener">o</button><input id="inside" />`;
    const opener = document.getElementById("opener") as HTMLElement;
    const { result, rerender } = renderHook(({ open }) => useOpenerFocusReturn(open), { initialProps: { open: false } });
    opener.focus();
    rerender({ open: true });
    (document.getElementById("inside") as HTMLElement).focus(); // an autoFocus field has taken focus by now
    const e = new Event("focusScope.unmountAutoFocus", { cancelable: true });
    result.current.onCloseAutoFocus(e);
    expect(e.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(opener);
  });

  // @covers FR-01.38
  it("leaves Radix alone when the opener is gone, or never existed", () => {
    document.body.innerHTML = `<button id="opener">o</button>`;
    const { result, rerender } = renderHook(({ open }) => useOpenerFocusReturn(open), { initialProps: { open: false } });
    (document.getElementById("opener") as HTMLElement).focus();
    rerender({ open: true });
    document.body.innerHTML = "";
    const gone = new Event("x", { cancelable: true });
    result.current.onCloseAutoFocus(gone);
    expect(gone.defaultPrevented).toBe(false);
    (document.activeElement as HTMLElement | null)?.blur();
    rerender({ open: false });
    rerender({ open: true }); // nothing focused: body
    const none = new Event("x", { cancelable: true });
    result.current.onCloseAutoFocus(none);
    expect(none.defaultPrevented).toBe(false);
  });

  // @covers FR-01.38
  it("does not steal focus when Radix already chose where it goes", () => {
    document.body.innerHTML = `<button id="opener">o</button>`;
    const { result, rerender } = renderHook(({ open }) => useOpenerFocusReturn(open), { initialProps: { open: false } });
    (document.getElementById("opener") as HTMLElement).focus();
    rerender({ open: true });
    const e = new Event("x", { cancelable: true });
    e.preventDefault();
    result.current.onCloseAutoFocus(e);
    expect(document.activeElement).toBe(document.getElementById("opener")); // untouched, still there
  });
});

describe("useOpenerFocusReturn from a menu item", () => {
  // @covers FR-01.38
  it("returns to the menu's trigger when the opener was a menu item that left with its menu", () => {
    document.body.innerHTML = `<button id="trig">t</button><div role="menu" aria-labelledby="trig"><button id="item">i</button></div>`;
    const { result, rerender } = renderHook(({ open }) => useOpenerFocusReturn(open), { initialProps: { open: false } });
    (document.getElementById("item") as HTMLElement).focus();
    rerender({ open: true });
    document.querySelector("[role=menu]")?.remove();
    const e = new Event("x", { cancelable: true });
    result.current.onCloseAutoFocus(e);
    expect(document.activeElement?.id).toBe("trig");
  });
});

describe("useOpenerFocusReturn from a submenu item", () => {
  // @covers FR-01.38
  it("climbs to the outermost menu's trigger", () => {
    document.body.innerHTML = `<button id="trig">t</button><div role="menu" aria-labelledby="trig"><button id="sub">s</button></div><div role="menu" aria-labelledby="sub"><button id="item">i</button></div>`;
    const { result, rerender } = renderHook(({ open }) => useOpenerFocusReturn(open), { initialProps: { open: false } });
    (document.getElementById("item") as HTMLElement).focus();
    rerender({ open: true });
    document.querySelectorAll("[role=menu]").forEach((m) => m.remove());
    document.getElementById("sub")?.remove();
    const e = new Event("x", { cancelable: true });
    result.current.onCloseAutoFocus(e);
    expect(document.activeElement?.id).toBe("trig");
  });
});
