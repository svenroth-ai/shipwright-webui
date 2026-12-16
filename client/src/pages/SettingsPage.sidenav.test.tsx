/*
 * Settings on a tablet or desktop (FR-01.38): the sections as a side navigation
 * beside the chosen card; the first card shows when no section is given.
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

beforeEach(() => {
  server.use(http.get("/api/projects", () => HttpResponse.json({ data: [] })));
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
    ],
    { initialEntries: [path] },
  );
  return render(
    <QueryClientProvider client={qc}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

describe.each([820, 1440])("Settings side navigation at %i px", (width) => {
  // @covers FR-01.38
  it("lists the sections beside the first card when no section is given", async () => {
    renderAt(width, "/settings");
    const nav = await screen.findByTestId("settings-side-nav");
    expect(within(nav).getByRole("link", { name: "Terminal" })).toBeInTheDocument();
    expect(within(nav).getByRole("link", { name: "Reminder mail" })).toHaveAttribute("aria-current", "page");
    expect(screen.queryByTestId("nav-row-terminal")).toBeNull();
    expect(await screen.findByTestId("settings-reminder-mail")).toBeVisible();
    expect(screen.getByTestId("settings-terminal")).not.toBeVisible();
  });

  // @covers FR-01.38
  it("shows only the chosen card and marks its row", async () => {
    renderAt(width, "/settings/actions");
    await waitFor(() => expect(screen.getByTestId("settings-configure-actions")).toBeVisible());
    expect(screen.getByTestId("settings-nav-actions")).toHaveAttribute("aria-current", "page");
    expect(screen.getByTestId("settings-nav-terminal")).not.toHaveAttribute("aria-current");
    expect(screen.getByTestId("settings-header")).not.toHaveTextContent("Back to");
  });

  // @covers FR-01.38
  it("switches the card when a row is chosen", async () => {
    renderAt(width, "/settings/actions");
    await screen.findByTestId("settings-side-nav");
    fireEvent.click(screen.getByTestId("settings-nav-reminder-mail"));
    await waitFor(() => expect(screen.getByTestId("settings-nav-reminder-mail")).toHaveAttribute("aria-current", "page"));
    expect(screen.getByTestId("settings-configure-actions")).not.toBeVisible();
  });
});

describe("Settings side navigation is wide-only", () => {
  // @covers FR-01.38
  it("a phone has no side navigation", async () => {
    renderAt(390, "/settings");
    await screen.findByTestId("nav-row-terminal");
    expect(screen.queryByTestId("settings-side-nav")).toBeNull();
  });
});
