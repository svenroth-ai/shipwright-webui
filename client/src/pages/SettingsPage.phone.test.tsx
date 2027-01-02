/*
 * Settings on a phone (FR-01.38): a list that opens one card per page, a back
 * arrow, and controls that follow their help text.
 */
import { render, screen, waitFor, fireEvent, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { http, HttpResponse } from "msw";

import { server } from "../test/mocks/server";
import { installViewport } from "../test/viewport";
import { setStandaloneViewEnabled } from "../lib/standaloneView";
import SettingsPage from "./SettingsPage";

let restore: (() => void) | undefined;

const project = {
  id: "pX",
  name: "Gamma Repo",
  path: "/repo/gamma",
  profile: "vite-hono",
  status: "active",
  lastActive: "2026-06-14T00:00:00Z",
  createdAt: "2026-06-01T00:00:00Z",
};

beforeEach(() => {
  server.use(
    http.get("/api/projects", () => HttpResponse.json({ data: [project] })),
    http.get("/api/external/projects/:projectId/actions", () =>
      HttpResponse.json({
        actions: [],
        phases: [],
        defaults: { autonomy: "guided" },
        preview: { enabled: false, command: null, port: null, ready_path: null, ready_timeout_seconds: null },
        diagnostics: [],
        fromUser: true,
      }),
    ),
  );
});

afterEach(() => {
  restore?.();
  restore = undefined;
  setStandaloneViewEnabled(false);
});

function renderAt(width: number, path: string) {
  restore = installViewport({ width, touch: width < 1200 });
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const router = createMemoryRouter(
    [
      { path: "/settings", element: <SettingsPage /> },
      { path: "/settings/:section", element: <SettingsPage /> },
      { path: "/more", element: <p>more screen</p> },
    ],
    { initialEntries: [path] },
  );
  render(
    <QueryClientProvider client={qc}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

const GENERAL = ["Reminder mail", "Task states", "Terminal", "Standalone view", "Stack profiles", "Configure actions", "Dictation", "Leadwright"];
const CLIENTS = ["Clients", "Claude", "Codex"];

describe("Settings on a phone", () => {
  // @covers FR-01.38
  it("lists every card of the page with what is currently set, and shows no card yet", async () => {
    renderAt(390, "/settings");
    const names = (label: string) => within(screen.getByRole("list", { name: label })).getAllByRole("link").map((l) => l.querySelector("span > span")!.textContent);
    expect(names("General")).toEqual(GENERAL);
    expect(names("Clients")).toEqual(CLIENTS);
    expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual(["General", "Clients"]);
    for (const heading of screen.getAllByRole("heading", { level: 2 })) expect(heading.closest("ul")).toBeNull();
    expect(screen.queryByTestId("settings-terminal")).toBeNull();
    expect(screen.getByRole("link", { name: /^Terminal/ })).toHaveAccessibleName(/GPU off/);
    expect(screen.getByRole("link", { name: /^Claude/ })).toHaveAccessibleName(/Appearance Auto/);
    expect(screen.getByRole("link", { name: /^Standalone view/ })).toHaveAccessibleName(/Off/);
    await waitFor(() =>
      expect(screen.getByRole("link", { name: /^Configure actions/ })).toHaveAccessibleName(/1 custom · 0 bundled/),
    );
  });

  // @covers FR-01.38
  it("opens one card on its own page and returns to the list with the back arrow", async () => {
    const router = renderAt(390, "/settings");
    fireEvent.click(screen.getByRole("link", { name: /^Terminal/ }));
    expect(await screen.findByTestId("settings-terminal")).toBeInTheDocument();
    expect(screen.queryByTestId("standalone-view-card")).toBeNull();
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Terminal");
    fireEvent.click(screen.getByRole("button", { name: "Back to Settings" }));
    expect(await screen.findByRole("list", { name: "General" })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/settings");
    expect(router.state.historyAction).toBe("POP");
  });

  // @covers FR-01.38
  it("a card opened by its address goes back to the list without a history loop", async () => {
    const router = renderAt(390, "/settings/standalone-view");
    expect(await screen.findByTestId("standalone-view-card")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Back to Settings" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/settings"));
    expect(router.state.historyAction).toBe("REPLACE");
  });

  // @covers FR-01.38
  it("the list leads back to More", async () => {
    const router = renderAt(390, "/settings");
    fireEvent.click(screen.getByRole("button", { name: "Back to More" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/more"));
  });

  // @covers FR-01.38
  it("the default runtime is the shared segmented control on touch, and a choice is saved", async () => {
    const saved: unknown[] = [];
    server.use(
      http.get("/api/settings", () => HttpResponse.json({ data: {} })),
      http.put("/api/settings", async ({ request }) => {
        const body = (await request.json()) as Record<string, unknown>;
        saved.push(body);
        return HttpResponse.json({ data: body });
      }),
    );
    renderAt(390, "/settings/clients");
    const group = await screen.findByRole("radiogroup", { name: "Runtime" });
    expect(group).toHaveClass("sw-seg");
    fireEvent.click(within(group).getByRole("radio", { name: "Codex" }));
    await waitFor(() => expect(saved).toContainEqual({ runtimeDefault: "codex" }));
  });

  // @covers FR-01.38
  it("the standalone view hides Stack profiles, also by address", () => {
    setStandaloneViewEnabled(true);
    renderAt(390, "/settings/stack-profiles");
    expect(screen.getByRole("list", { name: "General" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Stack profiles" })).toBeNull();
  });

  // @covers FR-01.38
  it("the terminal tick box follows its help text on a phone and leads it on a desktop", async () => {
    renderAt(390, "/settings/terminal");
    const order = () => {
      const box = screen.getByTestId("settings-terminal-gpu-checkbox");
      const help = document.querySelector('[data-settings-help="settings-terminal-gpu-checkbox"]')!;
      return help.compareDocumentPosition(box) & Node.DOCUMENT_POSITION_FOLLOWING ? "help-first" : "box-first";
    };
    await screen.findByTestId("settings-terminal");
    expect(order()).toBe("help-first");
  });

  // @covers FR-01.38
  it("a wide screen keeps every card mounted and shows the chosen one", async () => {
    renderAt(1440, "/settings/terminal");
    expect(await screen.findByTestId("settings-terminal")).toBeInTheDocument();
    expect(screen.getByTestId("standalone-view-card")).toBeInTheDocument();
    expect(screen.getByTestId("settings-terminal")).toBeVisible();
    expect(screen.queryByRole("button", { name: /Back to/ })).toBeNull();
    const box = screen.getByTestId("settings-terminal-gpu-checkbox");
    const help = document.querySelector('[data-settings-help="settings-terminal-gpu-checkbox"]')!;
    expect(box.compareDocumentPosition(help) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});
