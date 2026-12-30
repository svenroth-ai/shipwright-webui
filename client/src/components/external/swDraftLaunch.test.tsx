/* Launch of a saved 2.0 draft: the change is started through `sw`; the 1.0 launch is never asked. */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { ExternalTask } from "../../lib/externalApi";
import { TerminalLaunchButton } from "./TerminalLaunchButton";

const draft = { taskId: "t1", projectId: "p1", state: "draft", actionId: "new-iterate" } as ExternalTask;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function Where() {
  return <p data-testid="where">{useLocation().pathname}</p>;
}

function open(version: string, start: () => Response) {
  const posts: Array<[string, unknown]> = [];
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (init?.method === "POST") posts.push([url, JSON.parse(String(init.body ?? "{}"))]);
    if (url.includes("/sw-changes")) return start();
    if (url.endsWith("/api/projects")) return json({ data: [{ id: "p1", settings: { shipwrightVersion: version } }] });
    return json({ target: "chat", task: { taskId: "t1" }, started: true });
  }));
  render(
    <MemoryRouter>
      <QueryClientProvider client={new QueryClient()}>
        <TerminalLaunchButton task={draft} variant="solid" />
        <Routes>
          <Route path="*" element={<Where />} />
        </Routes>
      </QueryClientProvider>
    </MemoryRouter>,
  );
  return posts;
}

const click = async () => {
  await waitFor(() => expect(vi.mocked(fetch)).toHaveBeenCalled());
  await new Promise((resolve) => setTimeout(resolve, 20));
  fireEvent.click(screen.getByTestId("terminal-launch-solid-launch"));
};

describe("Launch on a saved 2.0 draft", () => {
  // @covers FR-01.01
  it("starts the change and opens its page", async () => {
    const posts = open("2.0", () => json({ changeId: "a", taskId: "sw:p1:a" }, 201));
    await click();
    await waitFor(() => expect(screen.getByTestId("where").textContent).toBe("/tasks/sw:p1:a"));
    expect(posts).toEqual([["/api/external/projects/p1/sw-changes", { draftTaskId: "t1" }]]);
  });

  // @covers FR-01.01
  it("stays with sw's words when the start is refused", async () => {
    open("2.0", () => json({ error: "The change exists already" }, 409));
    await click();
    expect((await screen.findByTestId("terminal-launch-error")).textContent).toBe("The change exists already");
    expect(screen.getByTestId("where").textContent).toBe("/");
  });

  // @covers FR-01.01
  it("is the ordinary launch in a 1.0 project", async () => {
    const posts = open("1.0", () => json({}, 500));
    await click();
    await waitFor(() => expect(posts.map(([url]) => url)).toEqual(["/api/external/tasks/t1/launch"]));
  });
});
