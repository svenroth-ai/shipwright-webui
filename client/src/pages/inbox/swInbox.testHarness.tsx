/* The Inbox with one invented Shipwright 2.0 entry, shared by its two test files. Their `vi.mock` calls come first. */
import { act, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, vi } from "vitest";

import InboxPage from "../InboxPage";
import { listInbox, type InboxItem } from "../../lib/externalApi";
import type { SwInboxAction } from "../../lib/swInboxApi";
import { INBOX_QUERY_KEY } from "../../hooks/inboxQueryKey";
import { installViewport } from "../../test/viewport";

export const KEY = "swq:p:change:one";
export const confirm: Extract<SwInboxAction, { type: "confirm" }> = { type: "confirm", decisionId: "d", digest: "abc", shown: "h", fingerprint: "f1" };
export const resume: Extract<SwInboxAction, { type: "resume" }> = { type: "resume", question: "Test failed repeatedly" };
export const entry = (action: SwInboxAction | undefined): InboxItem => ({
  kind: "sw_question", taskId: KEY, sessionUuid: KEY, taskTitle: "one", projectId: "p", refId: "one", title: "Right?", text: "body",
  ...(action ? { action } : {}),
  ...(action?.type === "resume" ? { stop: "other" as const } : {}),
});

let restore: (() => void) | null = null;
afterEach(() => {
  restore?.();
  restore = null;
  vi.unstubAllGlobals();
  vi.mocked(listInbox).mockReset();
});

export function renderInbox(reply: () => Promise<Response>, { phone = false, action = confirm as SwInboxAction } = {}) {
  if (phone) restore = installViewport({ width: 390, touch: true });
  vi.mocked(listInbox).mockResolvedValue([entry(action)]);
  const fetchMock = vi.fn((..._args: unknown[]) => reply());
  vi.stubGlobal("fetch", fetchMock);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={["/inbox"]}>
        <InboxPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  const posts = () => fetchMock.mock.calls.filter(([url]) => /^\/api\/external\/(inbox\/sw\/|projects\/p\/sw-changes\/)/.test(String(url)));
  const read = () => act(() => client.refetchQueries({ queryKey: INBOX_QUERY_KEY }));
  return { posts, read };
}

export const json = (status: number, body: unknown) => async () => new Response(JSON.stringify(body), { status });
export const rowButton = () => screen.findByTestId(`inbox-row-resume-${KEY}`);
export const review = () => screen.findByTestId(`inbox-row-review-${KEY}`);

/** jsdom has no PointerEvent: one that carries what the swipe reads. */
export function swipe(el: Element, from: number, to: number) {
  for (const [type, x] of [["pointerdown", from], ["pointermove", to], ["pointerup", to]] as const) {
    const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: 100 });
    Object.defineProperties(event, { pointerType: { value: "touch" }, pointerId: { value: 1 } });
    fireEvent(el, event);
  }
}
