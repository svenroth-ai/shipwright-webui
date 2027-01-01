/*
 * ChatModelMenu — "Default" names the model it stands for and the menu changes the WebUI's `defaultModel` (FR-01.86).
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ChatMeta } from "../../types/chatWire";
import { ChatChips } from "./ChatChips";

const models = [{ value: "default", model: "claude-opus-5-5" }, { value: "opus", model: "claude-opus-5-5" }, { value: "sonnet", model: "claude-sonnet-5-5" }];
const meta = (over: Partial<ChatMeta> = {}): ChatMeta => ({ taskId: "t", status: "idle", model: null, mode: null, sessionId: null, unknownLines: 0, models, ...over });

let stored: Record<string, unknown>;
const puts: unknown[] = [];
beforeEach(() => {
  stored = {};
  puts.length = 0;
  vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
    if (init?.method === "PUT") { const b = JSON.parse(String(init.body)); puts.push(b); stored = { ...stored, ...b }; }
    return new Response(JSON.stringify({ data: stored }), { status: 200, headers: { "content-type": "application/json" } });
  }));
});
afterEach(() => vi.unstubAllGlobals());

const show = (m: ChatMeta, unattended = false) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <ChatChips meta={m} unattended={unattended} disabled={false} onModel={vi.fn()} onMode={vi.fn()} />
  </QueryClientProvider>,
);
const pill = () => screen.getByTestId("chat-chip-model");
const open = () => fireEvent.keyDown(pill(), { key: "Enter" });

describe.each([["a chat", false], ["the chat of a 2.0 change", true]])("the Default model in %s", (_name, unattended) => {
  // @covers FR-01.86
  it("is the CLI's own while nothing is set, then the server's, then the setting", async () => {
    show(meta(), unattended);
    expect(pill()).toHaveTextContent("Opus 5.5");
    open();
    expect(screen.getByTestId("chat-menu-default-model")).toHaveTextContent("Opus 5.5");
  });

  // @covers FR-01.86
  it("names the server's own default where the setting is unset", () => {
    show(meta({ hostDefaultModel: "sonnet" }), unattended);
    expect(pill()).toHaveTextContent("Sonnet 5.5");
  });

  // @covers FR-01.86
  it("reads the setting and writes it from the menu", async () => {
    stored = { defaultModel: "sonnet" };
    show(meta({ hostDefaultModel: "opus" }), unattended);
    await waitFor(() => expect(pill()).toHaveTextContent("Sonnet 5.5"));
    open();
    expect(screen.getByTestId("chat-menu-default-model")).toHaveTextContent("Sonnet 5.5");
    fireEvent.click(screen.getByTestId("chat-menu-default-change"));
    const entries = screen.getAllByTestId("chat-menu-default-item");
    expect(entries.map((e) => e.textContent)).toEqual(["Claude's default", "Opus 5.5", "Sonnet 5.5"]);
    expect(entries[2]!.querySelector("svg")).not.toBeNull();
    fireEvent.click(entries[0]!);
    await waitFor(() => expect(puts).toEqual([{ defaultModel: "" }]));
    await waitFor(() => expect(pill()).toHaveTextContent("Opus 5.5"));
  });
});
