/*
 * MermaidRenderer — zoom, drag, start position and full screen width. jsdom lays nothing out, so the sizes and
 * rectangles are stubbed here; the real layout is proven in e2e/flows/mermaid-zoom-pan.spec.ts.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";

const SVG = '<svg width="2000" height="1000" viewBox="0 0 2000 1000"><g class="node" id="m-flowchart-B-1"></g><g class="node" id="m-flowchart-A-0"></g></svg>';
/** Pie, mindmap and others: sized in percent. */
const PERCENT = '<svg width="100%" viewBox="0 0 200 100" style="max-width: 200px"></svg>';
const draw = vi.fn(async (_id: string, text: string) => ({ svg: text.startsWith("pie") ? PERCENT : SVG }));
vi.mock("mermaid", () => ({ default: { initialize: vi.fn(), render: (id: string, text: string) => draw(id, text) } }));

import { MermaidRenderer } from "./MermaidRenderer";

/** The box is 400x300; the drawing follows the scale set on it; node A lies far right and below. */
let boxWidth = 400;
let drawingWidth = 2000;
const rect = (left: number, top: number, width: number, height: number) =>
  ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) }) as DOMRect;

beforeEach(() => {
  boxWidth = 400;
  drawingWidth = 2000;
  vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockImplementation(() => drawingWidth);
  vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockImplementation(() => drawingWidth / 2);
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(() => boxWidth);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(300);
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    if (this.tagName.toLowerCase() === "svg") {
      const scale = /scale\(([\d.]+)\)/.exec((this.parentElement as HTMLElement).style.transform);
      const s = scale ? Number(scale[1]) : 1;
      // A percent drawing is as wide as the element around it says, else as wide as the pane (700).
      if (this.getAttribute("width") === "100%") {
        const around = parseFloat((this.parentElement as HTMLElement).style.width) || 700;
        return rect(0, 0, around * s, (around / 2) * s);
      }
      return rect(0, 0, 2000 * s, 1000 * s);
    }
    if (this.id.endsWith("A-0")) return rect(900, 700, 100, 40);
    if (this.id.endsWith("B-1")) return rect(10, 10, 100, 40);
    return rect(0, 0, boxWidth, 300);
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function drawn(text = "flowchart LR; A-->B") {
  render(<MermaidRenderer text={text} />);
  await screen.findByTestId("smart-viewer-mermaid-reset");
  const viewport = screen.getByTestId("smart-viewer-mermaid-viewport");
  const content = screen.getByTestId("smart-viewer-mermaid-svg");
  const scale = () => Number(/scale\(([\d.]+)\)/.exec(content.style.transform)?.[1] ?? 1);
  return { viewport, content, scale };
}
const click = (id: string) => act(() => screen.getByTestId(`smart-viewer-mermaid-${id}`).click());

describe("MermaidRenderer — a large diagram", () => {
  // @covers FR-01.02
  it("starts at the node the source names first", async () => {
    const { viewport } = await drawn();
    expect(viewport.scrollLeft).toBe(876);
    expect(viewport.scrollTop).toBe(676);
  });

  // @covers FR-01.02
  it("goes back to the first node when fit to width is switched off", async () => {
    const { viewport } = await drawn();
    click("fit");
    expect(viewport.scrollLeft).toBe(876); // jsdom keeps what scrollTo would reset
    viewport.scrollLeft = 0;
    viewport.scrollTop = 0;
    click("fit");
    expect([viewport.scrollLeft, viewport.scrollTop]).toEqual([876, 676]);
  });

  // @covers FR-01.02
  it("a drawing sized in percent zooms from its size on screen", async () => {
    const { content, scale } = await drawn("pie title x");
    click("zoom-in");
    expect(scale()).toBe(1.25);
    expect(content.style.width).toBe("700px");
    click("zoom-in");
    expect(content.style.width).toBe("700px");
    expect((content.parentElement as HTMLElement).style.width).toBe(`${700 * 1.5625}px`);
  });

  // @covers FR-01.02
  it("a drawing that fits its box keeps selectable text until it is zoomed in", async () => {
    drawingWidth = 100;
    const { viewport } = await drawn();
    const down = () => {
      const e = Object.assign(new MouseEvent("pointerdown", { bubbles: true, cancelable: true, clientX: 50, clientY: 50, button: 0, buttons: 1 }), { pointerType: "mouse" });
      act(() => void viewport.dispatchEvent(e));
      act(() => void window.dispatchEvent(new MouseEvent("pointerup", { bubbles: true })));
      return e.defaultPrevented;
    };
    fireEvent.pointerOver(viewport);
    expect(viewport.style.cursor).toBe("");
    expect(down()).toBe(false);
    click("zoom-in");
    fireEvent.pointerOver(viewport);
    expect(viewport.style.cursor).toBe("grab");
    expect(down()).toBe(true);
  });

  // @covers FR-01.02
  it("keys work with the focus on a button", async () => {
    const { scale } = await drawn();
    fireEvent.keyDown(screen.getByTestId("smart-viewer-mermaid-zoom-out"), { key: "+" });
    expect(scale()).toBe(1.25);
  });

  // @covers FR-01.02
  it("zooms by button and key, keeps the drawing, and resets", async () => {
    const { viewport, content, scale } = await drawn();
    const svg = content.querySelector("svg");
    click("zoom-in");
    expect(scale()).toBe(1.25);
    expect((content.parentElement as HTMLElement).style.width).toBe("2500px");
    click("zoom-out");
    expect(content.style.transform).toBe("");
    fireEvent.keyDown(viewport, { key: "+" });
    expect(scale()).toBe(1.25);
    fireEvent.keyDown(viewport, { key: "-" });
    fireEvent.keyDown(viewport, { key: "-" });
    expect(scale()).toBe(0.8);
    fireEvent.keyDown(viewport, { key: "+", ctrlKey: true });
    fireEvent.keyDown(viewport, { key: "x" });
    expect(scale()).toBe(0.8);
    fireEvent.keyDown(viewport, { key: "0" });
    expect(content.style.transform).toBe("");
    expect(content.querySelector("svg")).toBe(svg);
  });

  // @covers FR-01.02
  it("zooms by Ctrl and wheel and by two fingers; a plain wheel does not", async () => {
    const { viewport, scale } = await drawn();
    fireEvent.wheel(viewport, { deltaY: -100 });
    expect(scale()).toBe(1);
    fireEvent.wheel(viewport, { deltaY: -100, ctrlKey: true });
    expect(scale()).toBeGreaterThan(1);
    click("reset");
    const fingers = (a: number, b: number) => ({ touches: [{ clientX: a, clientY: 50 }, { clientX: b, clientY: 50 }] });
    fireEvent.touchStart(viewport, fingers(100, 200));
    fireEvent.touchMove(viewport, fingers(125, 175));
    expect(scale()).toBe(0.5);
    fireEvent.touchMove(viewport, { touches: [{ clientX: 1, clientY: 1 }] });
    expect(scale()).toBe(0.5);
  });

  // @covers FR-01.02
  it("moves with the mouse, and the click that ends a drag opens nothing", async () => {
    const { viewport, content } = await drawn();
    const clicked = vi.fn();
    content.addEventListener("click", clicked);
    // jsdom has no PointerEvent: a MouseEvent with the pointer type does the same here.
    const pointer = (target: EventTarget, type: string, x: number, y: number, pointerType = "mouse") =>
      act(() => void target.dispatchEvent(Object.assign(new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0, buttons: 1 }), { pointerType })));
    viewport.scrollLeft = 100;
    viewport.scrollTop = 100;
    pointer(viewport, "pointerdown", 200, 200, "touch");
    pointer(window, "pointermove", 100, 100);
    expect(viewport.scrollLeft).toBe(100);
    pointer(viewport, "pointerdown", 200, 200);
    pointer(window, "pointermove", 201, 200);
    expect(viewport.scrollLeft).toBe(100);
    pointer(window, "pointermove", 150, 170);
    pointer(window, "pointerup", 150, 170);
    expect([viewport.scrollLeft, viewport.scrollTop]).toEqual([150, 130]);
    fireEvent.click(content);
    expect(clicked).not.toHaveBeenCalled();
    fireEvent.click(content);
    expect(clicked).toHaveBeenCalledTimes(1);

    // Released outside the page: the next move ends the drag.
    pointer(viewport, "pointerdown", 200, 200);
    act(() => void window.dispatchEvent(new MouseEvent("pointermove", { clientX: 10, clientY: 10, buttons: 0 })));
    pointer(window, "pointermove", 10, 10);
    expect([viewport.scrollLeft, viewport.scrollTop]).toEqual([150, 130]);
  });

  // @covers FR-01.02
  it("a lifted finger starts the pinch anew", async () => {
    const { viewport, scale } = await drawn();
    const fingers = (a: number, b: number) => ({ touches: [{ clientX: a, clientY: 50 }, { clientX: b, clientY: 50 }] });
    fireEvent.touchStart(viewport, fingers(100, 200));
    fireEvent.touchEnd(viewport, { touches: [] });
    fireEvent.touchMove(viewport, fingers(140, 160));
    expect(scale()).toBe(1);
  });

  // @covers FR-01.02
  it("full width keeps Tab inside and still offers the way out after an error", async () => {
    const { rerender } = render(<MermaidRenderer text="flowchart LR; A-->B" />);
    await screen.findByTestId("smart-viewer-mermaid-reset");
    click("wide");
    const root = screen.getByTestId("smart-viewer-mermaid");
    expect(root.getAttribute("role")).toBe("dialog");
    const buttons = [...root.querySelectorAll("button")];
    const viewport = screen.getByTestId("smart-viewer-mermaid-viewport");
    viewport.focus();
    fireEvent.keyDown(document.activeElement!, { key: "Tab" });
    expect(document.activeElement).toBe(buttons[0]);
    fireEvent.keyDown(document.activeElement!, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(viewport);
    draw.mockRejectedValueOnce(new Error("Parse error on line 2:\n...A-->"));
    rerender(<MermaidRenderer text="flowchart LR; A-->" />);
    await screen.findByTestId("smart-viewer-mermaid-error");
    expect(screen.getByTestId("smart-viewer-mermaid-error").className).toContain("whitespace-pre-wrap");
    click("wide");
    expect(screen.queryByTestId("smart-viewer-mermaid-wide")).toBeNull();
    expect(root.hasAttribute("role")).toBe(false);
  });

  // @covers FR-01.02
  it("a zoom step leaves fit to width", async () => {
    const { content } = await drawn();
    click("fit");
    expect(content.className).toContain("max-w-full");
    click("zoom-in");
    expect(content.className).toContain("max-w-none");
    expect(screen.getByTestId("smart-viewer-mermaid-fit").getAttribute("aria-pressed")).toBe("false");
  });

  // @covers FR-01.02
  it("takes the full screen width and leaves it with Escape or the button, without another listener seeing Escape", async () => {
    await drawn();
    const root = screen.getByTestId("smart-viewer-mermaid");
    const show = vi.fn();
    Object.assign(root, { showPopover: show, hidePopover: vi.fn() });
    const outside = vi.fn();
    document.addEventListener("keydown", outside, true);
    click("wide");
    expect(show).toHaveBeenCalled();
    expect(root.getAttribute("popover")).toBe("manual");
    expect(root.style.position).toBe("fixed");
    fireEvent.keyDown(document.body, { key: "a" });
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(outside).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(root.hasAttribute("popover")).toBe(false));
    click("wide");
    click("wide");
    expect(root.style.position).toBe("");
    document.removeEventListener("keydown", outside, true);
  });

  // @covers FR-01.02
  it("drawn in a hidden pane, it goes to the first node once the pane is shown", async () => {
    let shown: () => void = () => {};
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(cb: () => void) {
          shown = cb;
        }
        observe() {}
        disconnect() {}
      },
    );
    boxWidth = 0;
    const { viewport } = await drawn();
    act(() => shown());
    expect(viewport.scrollLeft).toBe(0);
    boxWidth = 400;
    act(() => shown());
    expect(viewport.scrollLeft).toBe(876);
  });
});
