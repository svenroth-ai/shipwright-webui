/* "New campaign" of a 2.0 project: the "New change" dialog, but it creates and launches a `new-campaign` task that stores only what was typed. */
import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { makeFetchMock, PLAIN_ACTION, renderModal } from "./__testFixtures";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const SW_PROJECT = { id: "p1", name: "two", path: "/two", settings: { shipwrightVersion: "2.0" } };
const CAMPAIGN_ACTION = { ...PLAIN_ACTION, id: "new-campaign", label: "New campaign", modal_fields: ["title", "description"] };

function open() {
  const captured = { create: { body: "" }, launch: { body: "" } };
  const calls: string[] = [];
  const base = makeFetchMock({ captureCreate: captured.create, captureLaunch: captured.launch });
  globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    if (init?.method === "POST") calls.push(String(input));
    return base(input as never, init as never);
  }) as unknown as typeof fetch;
  renderModal({ action: CAMPAIGN_ACTION, onToast: () => {}, projectsOverride: [SW_PROJECT], scopedProjectId: "p1" } as never);
  return { captured, calls };
}

async function fill(runtime: string) {
  await act(async () => {
    fireEvent.change(screen.getByTestId("new-issue-title-input"), { target: { value: "Exports" } });
    fireEvent.change(screen.getByRole("textbox", { name: "Description" }), { target: { value: "CSV and PDF" } });
  });
  if (runtime === "codex") {
    await act(async () => {
      fireEvent.click(screen.getByRole("radio", { name: /codex/i }));
    });
  }
}

const TYPED = "CSV and PDF";

describe("New campaign on 2.0", () => {
  // @covers FR-01.01
  it("shows the New change dialog without autonomy and More options", () => {
    open();
    expect(screen.getByRole("dialog").textContent).toContain("New campaign");
    expect(screen.getByRole("dialog").textContent).toContain("Launch starts a session that plans it with you.");
    expect(screen.queryByRole("radio", { name: /guided/i })).toBeNull();
    expect(screen.queryByTestId("new-issue-more-options-toggle")).toBeNull();
    expect(screen.getByTestId("new-issue-note").textContent).toContain("embedded terminal");
  });

  // @covers FR-01.01
  it.each(["claude", "codex"])("creates and launches a %s campaign planning task with the typed text alone", async (runtime) => {
    const { captured, calls } = open();
    await fill(runtime);
    await act(async () => {
      fireEvent.click(screen.getByTestId("new-issue-launch-btn"));
    });
    await waitFor(() => expect(captured.launch.body).toBeTruthy());
    const created = JSON.parse(captured.create.body);
    expect(created).toMatchObject({ actionId: "new-campaign", runtime, cwd: "/two", title: "Exports", description: TYPED });
    expect(created).not.toHaveProperty("autonomy");
    expect(JSON.parse(captured.launch.body)).toEqual({ actionId: "new-campaign", description: TYPED });
    expect(calls.some((url) => url.includes("/sw-changes"))).toBe(false);
  });

  // @covers FR-01.01
  it("saves a campaign planning task and launches nothing", async () => {
    const { captured } = open();
    await fill("claude");
    await act(async () => {
      fireEvent.click(screen.getByTestId("new-issue-save-btn"));
    });
    await waitFor(() => expect(captured.create.body).toBeTruthy());
    expect(JSON.parse(captured.create.body)).toMatchObject({ actionId: "new-campaign", description: TYPED });
    expect(captured.launch.body).toBe("");
  });
});
