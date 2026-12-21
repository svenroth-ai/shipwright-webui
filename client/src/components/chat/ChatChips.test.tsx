/*
 * ChatChips — the model menu before and after a process exists (FR-01.86, AC-6, E-17).
 */
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { ChatMeta } from "../../types/chatWire";
import { ChatAppearanceContext } from "../../hooks/useChatAppearance";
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

describe("the pills (FR-01.86 colours, AC 7, AC 8, E-3)", () => {
  // @covers FR-01.86
  it("show no arrow, and the model pill names family and version", () => {
    render(<ChatChips meta={meta("idle", { model: "claude-sonnet-5-5-20261001" })} disabled={false} onModel={vi.fn()} onMode={vi.fn()} />);
    for (const id of ["chat-chip-model", "chat-chip-mode"]) expect(screen.getByTestId(id).querySelector("svg")).toBeNull();
    expect(screen.getByTestId("chat-chip-model")).toHaveTextContent("Sonnet 5.5");
    expect(screen.getByTestId("chat-chip-model")).toHaveAttribute("aria-label", "Model: Sonnet 5.5");
  });

  // @covers FR-01.86
  it("the portalled menus carry the appearance themselves, so a dark chat never opens a light menu", () => {
    render(
      <ChatAppearanceContext.Provider value="light">
        <ChatChips meta={meta("idle")} disabled={false} onModel={vi.fn()} onMode={vi.fn()} />
      </ChatAppearanceContext.Provider>,
    );
    open();
    expect(screen.getByTestId("chat-menu-model")).toHaveAttribute("data-chat-appearance", "light");
    fireEvent.keyDown(screen.getByTestId("chat-chip-mode"), { key: "Enter" });
    expect(screen.getByTestId("chat-menu-mode")).toHaveAttribute("data-chat-appearance", "light");
  });
});

describe("the model menu names family and version (unit 2)", () => {
  // @covers FR-01.86
  it("every entry reads like the pill, from the ids the CLI listed", () => {
    render(<ChatChips meta={meta("idle", { model: "claude-sonnet-5-5", models: [{ value: "opus", model: "claude-opus-5-5" }, { value: "sonnet", model: "claude-sonnet-5-5" }, { value: "haiku", model: "claude-haiku-5-5" }] })} disabled={false} onModel={vi.fn()} onMode={vi.fn()} />);
    open();
    expect(screen.getAllByTestId("chat-menu-model-name").map((n) => n.textContent)).toEqual(["Default", "Opus 5.5", "Sonnet 5.5", "Haiku 5.5"]);
  });
});
