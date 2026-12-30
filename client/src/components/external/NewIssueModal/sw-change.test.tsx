/* "New change" of a Shipwright 2.0 project: Launch creates no task, Save to Backlog stores a draft, no 1.0 run options. */
import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ITERATE_ACTION, makeFetchMock, renderModal } from "./__testFixtures";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const SW_PROJECT = { id: "p1", name: "two", path: "/two", settings: { shipwrightVersion: "2.0" } };

function open(post: (url: string, body: string) => Response, action: typeof ITERATE_ACTION = ITERATE_ACTION) {
  const base = makeFetchMock({});
  const calls: string[] = [];
  globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (init?.method === "POST") calls.push(url);
    if (url.includes("/sw-changes")) return post(url, String(init?.body));
    return base(input as never, init as never);
  }) as unknown as typeof fetch;
  renderModal({ action, onToast: () => {}, projectsOverride: [SW_PROJECT], scopedProjectId: "p1" } as never);
  return calls;
}

async function launch() {
  await act(async () => {
    fireEvent.change(screen.getByTestId("new-issue-title-input"), { target: { value: "A button" } });
  });
  await act(async () => {
    fireEvent.click(screen.getByTestId("new-issue-launch-btn"));
  });
}

describe("New change on 2.0", () => {
  // @covers FR-01.01
  it("asks the server to start the change and creates no task", async () => {
    let sent = "";
    const calls = open((_url, body) => {
      sent = body;
      return new Response(JSON.stringify({ changeId: "a-button", taskId: "sw:p1:a-button" }), { status: 201 });
    });
    await launch();
    await waitFor(() => expect(sent).toBeTruthy());
    expect(JSON.parse(sent)).toEqual({ title: "A button", description: "", client: "claude", mode: "guided", board: {} });
    expect(calls).toEqual(["/api/external/projects/p1/sw-changes"]);
  });

  // @covers FR-01.01
  it("keeps the dialog open with the sentence sw gave", async () => {
    open(() => new Response(JSON.stringify({ error: "Commit pending changes" }), { status: 409 }));
    await launch();
    expect((await screen.findByTestId("new-issue-error")).textContent).toContain("Commit pending changes");
  });
});

describe("Save to Backlog on 2.0", () => {
  // @covers FR-01.01
  it("stores a draft task with mode and board fields and asks sw nothing", async () => {
    let sent: Record<string, unknown> = {};
    const calls: string[] = [];
    const base = makeFetchMock({});
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (init?.method === "POST") {
        calls.push(url);
        if (url === "/api/external/tasks") sent = JSON.parse(String(init.body));
      }
      return base(input as never, init as never);
    }) as unknown as typeof fetch;
    const action = { ...ITERATE_ACTION, modal_fields: ["title", "description", "autonomy", "domain", "priority", "complexityHint", "tags", "blockedBy"] };
    renderModal({ action, onToast: () => {}, projectsOverride: [SW_PROJECT], scopedProjectId: "p1" } as never);
    await act(async () => {
      fireEvent.change(screen.getByTestId("new-issue-title-input"), { target: { value: "A button" } });
    });
    await act(async () => {
      fireEvent.click(screen.getByText("More options"));
    });
    expect(screen.queryByTestId("new-issue-complexity-select")).toBeNull();
    expect(screen.getByTestId("command-preview-panel")).toBeTruthy();
    await act(async () => {
      fireEvent.change(screen.getByTestId("new-issue-priority-select"), { target: { value: "P1" } });
    });
    await act(async () => {
      fireEvent.click(screen.getByTestId("new-issue-save-btn"));
    });
    await waitFor(() => expect(sent.title).toBe("A button"));
    expect(sent).toMatchObject({ actionId: action.id, projectId: "p1", autonomy: "guided", priority: "P1" });
    expect(calls.filter((url) => !url.endsWith("/preview"))).toEqual(["/api/external/tasks"]);
  });
});

describe("what a 2.0 dialog asks for", () => {
  // @covers FR-01.01
  it("sends guided once the user chooses it", async () => {
    let sent = "";
    open((_url, body) => {
      sent = body;
      return new Response(JSON.stringify({ error: "no" }), { status: 409 });
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("radio", { name: /guided/i }));
    });
    await launch();
    await waitFor(() => expect(sent).toBeTruthy());
    expect(JSON.parse(sent).mode).toBe("guided");
  });

  // @covers FR-01.01
  it("neither shows nor requires the action's own parameters", async () => {
    let sent = "";
    const required = { ...ITERATE_ACTION, parameters: [{ name: "ticket", label: "Ticket number", type: "string" as const, required: true }] };
    open((_url, body) => {
      sent = body;
      return new Response(JSON.stringify({ error: "no" }), { status: 409 });
    }, required as never);
    expect(screen.queryByText("Ticket number")).toBeNull();
    await launch();
    await waitFor(() => expect(sent).toBeTruthy());
  });
});

describe("Fix now in a 2.0 project", () => {
  // @covers FR-01.01
  it("sends the finding with the start", async () => {
    let sent = "";
    const base = makeFetchMock({});
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (!String(input).includes("/sw-changes")) return base(input as never, init as never);
      sent = String(init?.body);
      return new Response(JSON.stringify({ error: "no" }), { status: 409 });
    }) as unknown as typeof fetch;
    renderModal({ action: ITERATE_ACTION, onToast: () => {}, projectsOverride: [SW_PROJECT], initialProjectId: "p1", fixNowForTriageId: "0123456789abcdef0123" } as never);
    await launch();
    await waitFor(() => expect(sent).toBeTruthy());
    expect(JSON.parse(sent).findingId).toBe("0123456789abcdef0123");
  });
});
