import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { GENERIC_ACTION, PLAIN_ACTION, makeFetchMock, renderModal } from "./__testFixtures";

const optInAction = { ...GENERIC_ACTION, modal_fields: ["title", "description", "runtime"] };
const settings = { codexAvailability: "both", codexIntegrationMode: "codextender", runtimeDefault: "claude" };

function stubFetch(captureCreate: { body?: string } = {}, prefs = settings) {
  const fetch = makeFetchMock({ captureCreate });
  vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) => {
    if (String(input).endsWith("/api/settings")) {
      return Promise.resolve(Response.json({ data: prefs }));
    }
    return fetch(input, init);
  });
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function selectCodexAndSave(action: typeof PLAIN_ACTION) {
  const captureCreate: { body?: string } = {};
  stubFetch(captureCreate);
  renderModal({ action });
  fireEvent.click(await screen.findByRole("radio", { name: "Codex" }));
  await assertSaved(captureCreate, action.id, "codex");
}

async function assertSaved(captureCreate: { body?: string }, actionId: string, runtime: string) {
  fireEvent.change(screen.getByTestId("new-issue-title-input"), { target: { value: "Plain work" } });
  fireEvent.click(screen.getByTestId("new-issue-save-btn"));
  await waitFor(() => expect(captureCreate.body).toBeDefined());
  expect(JSON.parse(captureCreate.body!)).toMatchObject({ actionId, runtime });
}

// @covers FR-01.74/AC09
it("saves the selected Codex runtime for Plain Claude", async () => {
  await selectCodexAndSave(PLAIN_ACTION);
});

// @covers FR-01.74/AC09
it("saves the selected Codex runtime for an opted-in custom action", async () => {
  await selectCodexAndSave(optInAction);
});

// @covers FR-01.74/AC10
it("opens on the action's preset instead of the global default and saves it untouched", async () => {
  const captureCreate: { body?: string } = {};
  stubFetch(captureCreate);
  renderModal({ action: { ...optInAction, runtime_default: "codex" } });
  const codex = await screen.findByRole("radio", { name: "Codex" });
  await waitFor(() => expect(codex.getAttribute("aria-checked")).toBe("true"));
  await assertSaved(captureCreate, optInAction.id, "codex");
});

// @covers FR-01.74/AC10
it("blocks a Codextender preset instead of falling back to native Codex or Claude", async () => {
  const light = { ...settings, codexIntegrationMode: "light" };
  stubFetch({}, light);
  renderModal({ action: { ...optInAction, runtime_default: "codex" } });
  fireEvent.change(screen.getByTestId("new-issue-title-input"), { target: { value: "Plain work" } });
  await screen.findByText(/This action requires Codextender/);
  expect(screen.getByTestId("new-issue-save-btn")).toBeDisabled();
  expect(screen.getByTestId("new-issue-launch-btn")).toBeDisabled();
});

// @covers FR-01.74/AC09
it("does not expose the picker for a custom action without the runtime field", async () => {
  stubFetch();
  const { qc } = renderModal({ action: GENERIC_ACTION });
  await waitFor(() => expect(qc.getQueryData(["settings"])).toEqual(settings));
  expect(screen.queryByRole("radiogroup", { name: "Runtime" })).toBeNull();
});

// @covers FR-01.74/AC09
it("blocks native Codex for a custom opt-in even when it is the global default", async () => {
  const light = { ...settings, codexIntegrationMode: "light", runtimeDefault: "codex" };
  stubFetch({}, light);
  renderModal({ action: optInAction });
  fireEvent.change(screen.getByTestId("new-issue-title-input"), { target: { value: "Plain work" } });
  await screen.findByText("This action requires Codextender for a Codex launch.");
  expect(screen.queryByRole("radiogroup", { name: "Runtime" })).toBeNull();
  expect(screen.getByTestId("new-issue-save-btn")).toBeDisabled();
  expect(screen.getByTestId("new-issue-launch-btn")).toBeDisabled();
});

// @covers FR-01.74/AC09
it("uses only the allowed runtime if settings change while the plain dialog is open", async () => {
  const captureCreate: { body?: string } = {};
  stubFetch(captureCreate);
  const { qc } = renderModal({ action: PLAIN_ACTION });
  expect(screen.queryByRole("radiogroup", { name: "Runtime" })).toBeNull();
  fireEvent.click(await screen.findByRole("radio", { name: "Codex" }));
  act(() => { qc.setQueryData(["settings"], { ...settings, codexAvailability: "claude_only" }); });
  await waitFor(() => expect(screen.queryByRole("radiogroup", { name: "Runtime" })).toBeNull());
  await assertSaved(captureCreate, PLAIN_ACTION.id, "claude");
});
