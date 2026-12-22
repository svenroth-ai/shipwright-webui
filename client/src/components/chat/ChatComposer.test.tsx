/*
 * ChatComposer (FR-01.86: AC-5, AC-6, AC-7, AC-8, E-8, E-14, E-21).
 */
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ChatMeta } from "../../types/chatWire";
import { ChatComposer, START_CANCEL_AFTER_MS } from "./ChatComposer";
import { ImagePreviews } from "./chatImages";
import { useChatDraft } from "./useChatDraft";

const meta = (status: ChatMeta["status"] = "idle", over: Partial<ChatMeta> = {}): ChatMeta => ({ taskId: "t", status, model: null, mode: null, sessionId: null, unknownLines: 0, ...over });

interface Handlers { onSend: () => void; onStop: () => void; onCancelStart: () => void; onModel: (m: string | null) => void; onMode: (m: "default" | "acceptEdits" | "auto" | "plan") => void }
function Harness({ status = "idle", ready = true, sending = false, handlers, initial = "", model = null }: { status?: ChatMeta["status"]; ready?: boolean; sending?: boolean; handlers: Handlers; initial?: string; model?: string | null }) {
  const previews = new ImagePreviews();
  const draft = useChatDraft("t1", previews);
  return (
    <>
      <button data-testid="seed" onClick={() => draft.setText(initial)} />
      <ChatComposer draft={draft} meta={meta(status, { model })} ready={ready} sending={sending} {...handlers} />
    </>
  );
}
const handlers = (): Handlers => ({ onSend: vi.fn(), onStop: vi.fn(), onCancelStart: vi.fn(), onModel: vi.fn(), onMode: vi.fn() });
const type = (text: string) => fireEvent.change(screen.getByTestId("chat-input"), { target: { value: text } });
const coarse = (on: boolean, phone = true) => { window.matchMedia = ((q: string) => ({ matches: on && (q.includes("coarse") || (phone && q.includes("max-width: 640px"))), media: q, addEventListener: () => undefined, removeEventListener: () => undefined })) as never; };

beforeEach(() => coarse(false));
afterEach(() => vi.useRealTimers());

describe("sending (AC-5)", () => {
  // @covers FR-01.86
  it("Enter sends with a mouse and keyboard, Shift+Enter does not", () => {
    const h = handlers();
    render(<Harness handlers={h} />);
    type("hello");
    fireEvent.keyDown(screen.getByTestId("chat-input"), { key: "Enter", shiftKey: true });
    expect(h.onSend).not.toHaveBeenCalled();
    fireEvent.keyDown(screen.getByTestId("chat-input"), { key: "Enter" });
    expect(h.onSend).toHaveBeenCalledTimes(1);
  });

  // @covers FR-01.86
  it("on a touch device Enter inserts a line break and only the button sends", () => {
    coarse(true);
    const h = handlers();
    render(<Harness handlers={h} />);
    type("hello");
    const ev = fireEvent.keyDown(screen.getByTestId("chat-input"), { key: "Enter" });
    expect(ev).toBe(true); // not prevented: the browser inserts the break
    expect(h.onSend).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("chat-send"));
    expect(h.onSend).toHaveBeenCalledTimes(1);
  });

  // @covers FR-01.86
  it("Send is disabled for an empty field, before the snapshot and while a send is in flight", () => {
    const h = handlers();
    const { rerender } = render(<Harness handlers={h} ready />);
    expect(screen.getByTestId("chat-send")).toBeDisabled();
    type("x");
    expect(screen.getByTestId("chat-send")).not.toBeDisabled();
    rerender(<Harness handlers={h} ready={false} />);
    expect(screen.getByTestId("chat-send")).toBeDisabled();
    rerender(<Harness handlers={h} ready sending />);
    expect(screen.getByTestId("chat-send")).toBeDisabled();
  });

  // @covers FR-01.86
  it("while a turn runs Stop is shown and Send stays available as soon as the field has content (E-14)", () => {
    const h = handlers();
    render(<Harness handlers={h} status="running" />);
    expect(screen.getByTestId("chat-stop")).toBeInTheDocument();
    expect(screen.getByTestId("chat-send")).toBeDisabled();
    type("queue me");
    expect(screen.getByTestId("chat-send")).not.toBeDisabled();
    fireEvent.click(screen.getByTestId("chat-stop"));
    expect(h.onStop).toHaveBeenCalled();
    expect(screen.getByTestId("chat-input")).not.toBeDisabled(); // the field stays usable
  });

  // @covers FR-01.86
  it("Stop is not there between turns", () => {
    render(<Harness handlers={handlers()} status="idle" />);
    expect(screen.queryByTestId("chat-stop")).toBeNull();
  });

  // @covers FR-01.86
  it("while starting the button is disabled for 10 s, then reads Cancel start and ends the chat (E-8)", () => {
    vi.useFakeTimers();
    const h = handlers();
    render(<Harness handlers={h} status="starting" />);
    expect(screen.getByTestId("chat-stop")).toBeDisabled();
    act(() => { vi.advanceTimersByTime(START_CANCEL_AFTER_MS + 10); });
    const btn = screen.getByTestId("chat-stop");
    expect(btn).not.toBeDisabled();
    expect(btn).toHaveTextContent("Cancel start");
    fireEvent.click(btn);
    expect(h.onCancelStart).toHaveBeenCalledTimes(1);
    expect(h.onStop).not.toHaveBeenCalled();
  });
});

describe("model and mode chips (AC-6)", () => {
  // @covers FR-01.86
  it("show the confirmed values and are disabled during a turn", () => {
    const { rerender } = render(<Harness handlers={handlers()} model="claude-sonnet-5" />);
    expect(screen.getByTestId("chat-chip-model")).toHaveTextContent("Sonnet");
    expect(screen.getByTestId("chat-chip-mode")).toHaveTextContent("Ask before edits");
    expect(screen.getByTestId("chat-chip-model")).not.toBeDisabled();
    rerender(<Harness handlers={handlers()} status="running" />);
    expect(screen.getByTestId("chat-chip-model")).toBeDisabled();
    expect(screen.getByTestId("chat-chip-mode")).toBeDisabled();
  });
});

describe("layout of the field (two rows)", () => {
  // @covers FR-01.86
  it("row 1 holds the text field with stop and send at its right end; row 2 holds plus, model, mode and there is no microphone", () => {
    render(<Harness handlers={handlers()} status="running" />);
    // since the tablet density round the field stands alone and stop and send END row 2 (the title is kept for traceability)
    const field = screen.getByTestId("chat-input");
    expect(field.parentElement!.className).toContain("chat-box");
    const bar = screen.getByTestId("chat-attach").parentElement!;
    expect(bar.className).toContain("chat-bar");
    // DOM order is the keyboard order: field, plus, pills, stop, send
    expect(Array.from(bar.querySelectorAll("button")).map((b) => b.getAttribute("data-testid"))).toEqual(["chat-attach", "chat-chip-model", "chat-chip-mode", "chat-stop", "chat-send"]);
    expect(field.compareDocumentPosition(bar) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  // @covers FR-01.86
  it("the chips carry the full label as accessible name and a short label for narrow screens", () => {
    render(<Harness handlers={handlers()} model="a-very-long-unknown-model-id" />);
    const model = screen.getByTestId("chat-chip-model");
    expect(model).toHaveAttribute("aria-label", "Model: a-very-long-unknown-model-id");
    expect(model.querySelector(".chat-chip-short")!.textContent).toBe("a-very-lo...");
    expect(screen.getByTestId("chat-chip-mode").querySelector(".chat-chip-short")!.textContent).toBe("Ask");
    expect(screen.getByTestId("chat-chip-mode").querySelector(".chat-chip-full")!.textContent).toBe("Ask before edits");
  });
});

describe("images (AC-7)", () => {
  const png = () => new File([new Uint8Array([137, 80, 78, 71])], "a.png", { type: "image/png" });

  // @covers FR-01.86
  it("a file chosen with the plus button uploads, shows a removable thumbnail and its path is sent", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ path: "/x/.pastes/a.png", kind: "png" }), { status: 200 }));
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    Object.assign(URL, { createObjectURL: () => "blob:x", revokeObjectURL: () => undefined });
    render(<Harness handlers={handlers()} />);
    fireEvent.change(screen.getByTestId("chat-file-input"), { target: { files: [png()] } });
    await waitFor(() => expect(screen.getByTestId("chat-thumbs")).toBeInTheDocument());
    await waitFor(() => expect(screen.getByTestId("chat-send")).not.toBeDisabled()); // an image alone is a message
    expect((fetchMock.mock.calls as unknown as string[][])[0]?.[0]).toBe("/api/chat/t1/paste-image");
    fireEvent.click(screen.getByTestId("chat-thumb-remove"));
    expect(screen.queryByTestId("chat-thumbs")).toBeNull();
  });

  // @covers FR-01.86
  it("a pasted image is added from the clipboard", async () => {
    globalThis.fetch = vi.fn(async () => new Response(JSON.stringify({ path: "/x/b.png", kind: "png" }), { status: 200 })) as unknown as typeof fetch;
    render(<Harness handlers={handlers()} />);
    fireEvent.paste(screen.getByTestId("chat-input"), { clipboardData: { files: [png()] } });
    await waitFor(() => expect(screen.getByTestId("chat-thumbs")).toBeInTheDocument());
  });

  // @covers FR-01.86
  it("a refused file shows the reason in plain words and no thumbnail stays", async () => {
    globalThis.fetch = vi.fn(async () => new Response(JSON.stringify({ error: "image_too_large" }), { status: 413 })) as unknown as typeof fetch;
    render(<Harness handlers={handlers()} />);
    fireEvent.change(screen.getByTestId("chat-file-input"), { target: { files: [png()] } });
    await waitFor(() => expect(screen.getByTestId("chat-image-error")).toHaveTextContent("too large"));
    expect(screen.queryByTestId("chat-thumbs")).toBeNull();
    fireEvent.change(screen.getByTestId("chat-file-input"), { target: { files: [new File(["x"], "n.txt", { type: "text/plain" })] } });
    await waitFor(() => expect(screen.getByTestId("chat-image-error")).toHaveTextContent("PNG"));
  });
});

describe("no microphone", () => {
  // @covers FR-01.86
  it("the field has no microphone and no dictation notice, whatever the browser supports", () => {
    (window as unknown as { SpeechRecognition?: unknown }).SpeechRecognition = class { start() { /* */ } stop() { /* */ } };
    try {
      render(<Harness handlers={handlers()} />);
      expect(screen.queryByTestId("chat-mic")).toBeNull();
      expect(screen.queryByTestId("chat-mic-note")).toBeNull();
      expect(screen.queryByTestId("chat-mic-blocked")).toBeNull();
      expect(screen.getByTestId("chat-attach")).toBeInTheDocument(); // the rest of the field is unaffected
    } finally {
      delete (window as unknown as { SpeechRecognition?: unknown }).SpeechRecognition;
    }
  });
});

describe("Enter on each kind of screen (O-4)", () => {
  const enter = (shiftKey = false, composing = false) => fireEvent.keyDown(screen.getByTestId("chat-input"), { key: "Enter", shiftKey, ...(composing ? { isComposing: true } : {}) });
  const run = (touch: boolean, phone: boolean) => {
    window.matchMedia = ((q: string) => ({ matches: (touch && q.includes("coarse")) || (phone && q.includes("max-width: 640px")), media: q, addEventListener: () => undefined, removeEventListener: () => undefined })) as never;
    const h = handlers();
    render(<Harness handlers={h} />);
    type("hello");
    return h;
  };

  // @covers FR-01.86
  it("Enter during a composition and the commit Enter right after compositionend never send; a later plain Enter sends", async () => {
    const h = run(false, false);
    const field = screen.getByTestId("chat-input");
    fireEvent.compositionStart(field);
    fireEvent.keyDown(field, { key: "Enter", isComposing: true }); // a real browser marks a key during composition
    expect(h.onSend).not.toHaveBeenCalled();
    fireEvent.compositionEnd(field);
    fireEvent.keyDown(field, { key: "Enter" }); // WebKit: the commit Enter in the same event turn, isComposing already false
    expect(h.onSend).not.toHaveBeenCalled();
    await new Promise((r) => setTimeout(r, 5));
    enter();
    expect(h.onSend).toHaveBeenCalledTimes(1);
  });

  // @covers FR-01.86
  it("a composition that lost its compositionend (blur) does not hold Enter back", () => {
    const h = run(false, false);
    const field = screen.getByTestId("chat-input");
    fireEvent.compositionStart(field);
    fireEvent.blur(field);
    fireEvent.keyDown(field, { key: "Enter", keyCode: 229 }); // a held-back Enter that only the blur reset can free
    expect(h.onSend).toHaveBeenCalledTimes(1);
  });

  // @covers FR-01.86
  it("a composition that lost its compositionend ends at the next plain key (not composing, not 229)", () => {
    const h = run(false, false);
    const field = screen.getByTestId("chat-input");
    fireEvent.compositionStart(field);
    fireEvent.keyDown(field, { key: "a" });
    enter();
    expect(h.onSend).toHaveBeenCalledTimes(1);
  });

  // @covers FR-01.86
  it("a plain Enter reported as key code 229 with no composition seen still sends (iPad hardware keyboard with predictive text)", () => {
    const h = run(false, false);
    fireEvent.keyDown(screen.getByTestId("chat-input"), { key: "Enter", keyCode: 229 });
    expect(h.onSend).toHaveBeenCalledTimes(1);
  });

  // @covers FR-01.86
  it("a mouse on a wide screen, a mouse on a narrow window and a touch tablet: Enter sends, Shift+Enter breaks the line", () => {
    for (const [touch, phone] of [[false, false], [false, true], [true, false]] as const) {
      const h = run(touch, phone);
      expect(enter()).toBe(false); // prevented: the line break is not inserted
      expect(h.onSend).toHaveBeenCalledTimes(1);
      expect(enter(true)).toBe(true);
      expect(h.onSend).toHaveBeenCalledTimes(1);
      expect(screen.getByTestId("chat-input")).toHaveAttribute("enterkeyhint", "send");
      cleanup();
    }
  });

  // @covers FR-01.86
  it("a phone-sized touch screen: Enter is a line break, only the button sends, the key hint says enter", () => {
    const h = run(true, true);
    expect(enter()).toBe(true);
    expect(h.onSend).not.toHaveBeenCalled();
    expect(screen.getByTestId("chat-input")).toHaveAttribute("enterkeyhint", "enter");
    fireEvent.click(screen.getByTestId("chat-send"));
    expect(h.onSend).toHaveBeenCalledTimes(1);
  });

  // @covers FR-01.86
  it("never while the input method is composing", () => {
    const h = run(false, false);
    enter(false, true);
    expect(h.onSend).not.toHaveBeenCalled();
  });
});

// @covers FR-01.86
describe("no system spell check in the field (O-9)", () => {
  // @covers FR-01.86
  it("the field turns spell check and auto-correct off", () => {
    render(<Harness handlers={handlers()} />);
    const field = screen.getByTestId("chat-input");
    expect(field.getAttribute("spellcheck")).toBe("false");
    expect(field.getAttribute("autocorrect")).toBe("off");
  });
});
