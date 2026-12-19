/*
 * ChatChips — the model menu before and after a process exists (FR-01.86, AC-6, E-17).
 */
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { ChatMeta } from "../../types/chatWire";
import { ChatChips } from "./ChatChips";
import { hasLiveProcess } from "./chatModelMode";

const meta = (status: ChatMeta["status"], over: Partial<ChatMeta> = {}): ChatMeta => ({ taskId: "t", status, model: null, mode: null, sessionId: null, unknownLines: 0, ...over });
const open = () => fireEvent.keyDown(screen.getByTestId("chat-chip-model"), { key: "Enter" });
const item = (label: string) => screen.getAllByTestId("chat-menu-model-item").find((i) => i.textContent?.includes(label))!;

describe("hasLiveProcess", () => {
  // @covers FR-01.86
  it("is true only once Claude has reported a session and the chat has not ended", () => {
    expect(hasLiveProcess(null)).toBe(false);
    expect(hasLiveProcess(meta("idle"))).toBe(false);
    expect(hasLiveProcess(meta("idle", { sessionId: "s" }))).toBe(true);
    expect(hasLiveProcess(meta("running", { sessionId: "s" }))).toBe(true);
    expect(hasLiveProcess(meta("ended", { sessionId: "s" }))).toBe(false);
  });
});

describe("the Default model item (R-6)", () => {
  // @covers FR-01.86
  it("stays selectable before a process exists: choosing it sends null", () => {
    const onModel = vi.fn();
    render(<ChatChips meta={meta("idle", { model: "sonnet" })} disabled={false} onModel={onModel} onMode={vi.fn()} />);
    open();
    expect(item("Default")).not.toHaveAttribute("data-disabled");
    fireEvent.click(item("Default"));
    expect(onModel).toHaveBeenCalledWith(null);
  });

  // @covers FR-01.86
  it("with a live process it is disabled and says why", () => {
    const onModel = vi.fn();
    render(<ChatChips meta={meta("idle", { model: "claude-sonnet-5", sessionId: "s" })} disabled={false} onModel={onModel} onMode={vi.fn()} />);
    open();
    expect(item("Default")).toHaveAttribute("data-disabled");
    expect(item("Default")).toHaveTextContent("before Claude has started");
    fireEvent.click(item("Default"));
    expect(onModel).not.toHaveBeenCalled();
  });

  // @covers FR-01.86
  it("a named model is still sent as its alias", () => {
    const onModel = vi.fn();
    render(<ChatChips meta={meta("idle")} disabled={false} onModel={onModel} onMode={vi.fn()} />);
    open();
    fireEvent.click(item("Haiku"));
    expect(onModel).toHaveBeenCalledWith("haiku");
  });
});
