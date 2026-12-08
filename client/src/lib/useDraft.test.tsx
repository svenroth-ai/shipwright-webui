import { act, renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement, type ReactNode } from "react";
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { useDraft, useForgetDraftsWith } from "./useDraft";

const client = new QueryClient();
const wrapper = ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client }, children);

function Owner() {
  useForgetDraftsWith(["form"]);
  return null;
}
const owner = (place: "pair" | "plain" | null) =>
  createElement(
    QueryClientProvider,
    { client },
    place === "pair" ? createElement("div", null, createElement(Owner)) : null,
    place === "plain" ? createElement("section", null, createElement(Owner)) : null,
  );

// @covers FR-01.38
describe("useForgetDraftsWith", () => {
  it("keeps the draft when its owner only moves, and drops it when the owner is gone", async () => {
    const draft = renderHook(() => useDraft("form", false), { wrapper });
    const view = render(owner("pair"));
    act(() => draft.result.current[1](true));
    await act(async () => view.rerender(owner("plain")));
    expect(draft.result.current[0]).toBe(true);
    await act(async () => view.rerender(owner(null)));
    expect(draft.result.current[0]).toBe(false);
  });
});
