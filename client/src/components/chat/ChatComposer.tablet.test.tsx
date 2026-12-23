/*
 * The message field in the tablet scope (FR-01.86): the composer holds off iOS focus zoom while the field has
 * the focus, and measures the field again when the scope flips, because the font changes between 14 and 16px.
 */
import { act, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ChatComposer } from "./ChatComposer";
import { ImagePreviews } from "./chatImages";
import { useChatDraft } from "./useChatDraft";

const BASE = "width=device-width, initial-scale=1.0";
const root = document.documentElement;
let meta: HTMLMetaElement;

function Harness() {
  const draft = useChatDraft("t1", new ImagePreviews());
  return <ChatComposer draft={draft} meta={null} ready sending={false} onSend={vi.fn()} onStop={vi.fn()} onCancelStart={vi.fn()} onModel={vi.fn()} onMode={vi.fn()} />;
}

beforeEach(() => {
  window.matchMedia = ((q: string) => ({ matches: q.includes("coarse"), media: q, addEventListener: () => undefined, removeEventListener: () => undefined })) as never;
  vi.stubGlobal("navigator", { userAgent: "Mozilla/5.0 (iPad; CPU OS 17_4 like Mac OS X)", platform: "iPad", maxTouchPoints: 5 });
  meta = document.createElement("meta");
  meta.name = "viewport";
  meta.content = BASE;
  document.head.appendChild(meta);
  Object.assign(root.dataset, { input: "touch", width: "medium", screen: "large" });
});
afterEach(() => {
  meta.remove();
  for (const key of ["input", "width", "screen"]) delete root.dataset[key];
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("message field on a tablet", () => {
  // @covers FR-01.86
  it("limits the viewport while the field has the focus and restores it on blur", () => {
    render(<Harness />);
    const field = screen.getByTestId("chat-input");
    act(() => field.focus());
    expect(meta.getAttribute("content")).toBe(`${BASE}, maximum-scale=1`);
    act(() => field.blur());
    expect(meta.getAttribute("content")).toBe(BASE);
  });

  // @covers FR-01.86
  it("measures the field again when the tablet scope flips, without a keystroke", async () => {
    let height = 60;
    vi.spyOn(HTMLTextAreaElement.prototype, "scrollHeight", "get").mockImplementation(() => height);
    render(<Harness />);
    const field = screen.getByTestId("chat-input");
    expect(field.style.height).toBe("60px");
    height = 72; // the same draft at 16px
    root.dataset.width = "compact";
    await waitFor(() => expect(field.style.height).toBe("72px"));
    height = 60;
    root.dataset.width = "medium";
    await waitFor(() => expect(field.style.height).toBe("60px"));
  });
});
