/*
 * More and Diagnostics (FR-01.38): version band, warning mark, phone back arrow.
 */
import { render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";
import { http, HttpResponse } from "msw";

import { server } from "../test/mocks/server";
import { installViewport } from "../test/viewport";
import DiagnosticsPage from "./DiagnosticsPage";
import MorePage from "./MorePage";

let restore: (() => void) | undefined;
afterEach(() => {
  restore?.();
  restore = undefined;
});

function snapshot(supported: boolean) {
  return {
    app: { version: "9.9.9" },
    shipwrightPlugin: { version: "1.2.3" },
    claudeCli: { raw: "2.0.0 (Claude Code)", parsed: { major: 2, minor: 0, patch: 0 }, minSupported: "2.1.0", supported },
    sessions: { total: 2, byState: { draft: 2 } },
  };
}

function renderAt(width: number, node: React.ReactNode, supported = true) {
  restore = installViewport({ width, touch: width < 1200 });
  server.use(http.get("/api/diagnostics", () => HttpResponse.json(snapshot(supported))));
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>{node}</MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("More page", () => {
  // @covers FR-01.38
  it("names the versions and groups the destinations", async () => {
    renderAt(390, <MorePage />);
    await waitFor(() =>
      expect(screen.getByTestId("more-band")).toHaveTextContent("WebUI 9.9.9 · plugin 1.2.3 · Claude CLI 2.0.0"),
    );
    expect(screen.getByRole("link", { name: "Diagnostics" })).toHaveAccessibleDescription("Versions, Claude CLI, sessions");
    expect(screen.getByRole("link", { name: "Settings" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Search and commands" })).toBeInTheDocument();
    expect(screen.queryByText("1 warning")).toBeNull();
  });

  // @covers FR-01.38
  it("marks Diagnostics when the Claude CLI is too old", async () => {
    renderAt(390, <MorePage />, false);
    expect(await screen.findByText("1 warning")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Diagnostics" })).toHaveAccessibleDescription(/1 warning/);
  });
});

describe("Diagnostics page", () => {
  // @covers FR-01.38
  it("shows name and value rows, the upgrade hint and a back arrow on a phone", async () => {
    renderAt(390, <DiagnosticsPage />, false);
    expect(await screen.findByTestId("cli-upgrade-hint")).toHaveTextContent("claude install latest");
    expect(screen.getByTestId("cli-supported-badge")).toHaveTextContent("no");
    expect(screen.getByText("Total tracked").nextElementSibling).toHaveTextContent("2");
    expect(screen.getByRole("button", { name: "Back to More" })).toBeInTheDocument();
  });

  // @covers FR-01.38
  it("has no back arrow on a desktop", async () => {
    renderAt(1440, <DiagnosticsPage />);
    expect(await screen.findByTestId("cli-supported-badge")).toHaveTextContent("yes");
    expect(screen.queryByRole("button", { name: "Back to More" })).toBeNull();
    expect(screen.queryByTestId("cli-upgrade-hint")).toBeNull();
  });
});
