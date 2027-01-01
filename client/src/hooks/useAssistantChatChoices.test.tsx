import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { useAssistantChatChoices } from "./useAssistantChatChoices";
import { rememberSubmitted, forgetSubmitted, savedOptions } from "../lib/assistantChatDraft";
import { readAssistantChatOptions } from "../lib/assistantChatApi";

vi.mock("../lib/assistantChatApi", () => ({
  assistantChatKey: ["assistant-chats"],
  readAssistantChatOptions: vi.fn(),
}));
const a = "claude-sonnet-5-6", b = "claude-haiku-5-5";
let model = a;
beforeEach(() => {
  sessionStorage.clear();
  model = a;
  vi.mocked(readAssistantChatOptions).mockImplementation(async () => ({
    models: [a, b], modes: ["dontAsk", "default"], defaultMode: "dontAsk", defaultModel: model,
  }));
});
afterEach(() => sessionStorage.clear());

it("inherits changes after a send, keeps mode-only choices independent and preserves explicit model overrides", async () => {
  const cache = new QueryClient({defaultOptions:{queries:{retry:false}}});
  const wrapper = ({children}:{children:ReactNode}) => <QueryClientProvider client={cache}>{children}</QueryClientProvider>;
  const {result} = renderHook(() => useAssistantChatChoices("a", "one"), {wrapper});
  await waitFor(() => expect(result.current.selection?.model).toBe(a));
  act(() => { rememberSubmitted("one", "synthetic", "id", {model:a,mode:"dontAsk"}); forgetSubmitted("one"); });
  expect(savedOptions("one")).toBeUndefined();
  act(() => result.current.choices?.onChange({model:a,mode:"default"}));
  expect(savedOptions("one")).toEqual({mode:"default"});
  model=b;
  await act(async () => { await cache.invalidateQueries({queryKey:["assistant-chats","options"]}); });
  await waitFor(() => expect(result.current.selection).toEqual({model:b,mode:"default"}));
  act(() => result.current.choices?.onChange({model:a,mode:"default"}));
  expect(savedOptions("one")).toEqual({model:a,mode:"default"});
  await act(async () => { await cache.invalidateQueries({queryKey:["assistant-chats","options"]}); });
  expect(result.current.selection).toEqual({model:a,mode:"default"});
});
