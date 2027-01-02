/*
 * Settings on a tablet or desktop (FR-01.38): the sections as a side navigation
 * beside the chosen card; the first card shows when no section is given.
 */
import { render, screen, waitFor, fireEvent, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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

describe("Settings page head and card structure on a wide screen", () => {
  // @covers FR-01.38
  it("the sub-line says what the page configures (B5)", async () => {
    renderAt(1440, "/settings");
    await screen.findByTestId("settings-side-nav");
    expect(screen.getByTestId("settings-header")).toHaveTextContent("Preferences for this Command Center");
    expect(screen.getByTestId("settings-header")).not.toHaveTextContent("your own Claude client");
  });

  // @covers FR-01.38
  it("the cards sit in one 720px area beside the navigation, each card with its title as the first child (B2)", async () => {
    renderAt(1440, "/settings");
    const area = await screen.findByTestId("settings-card-area");
    expect(area).toHaveClass("settings-card-area");
    const card = await screen.findByTestId("settings-reminder-mail");
    expect(card.firstElementChild?.tagName).toBe("H2");
    expect(card.querySelector(".settings-surface")).not.toBeNull();
  });
});

describe("Settings grouped into General and Clients", () => {
  // @covers FR-01.38
  it("lists General before Clients, each heading outside its list", async () => {
    renderAt(1440, "/settings");
    const nav = await screen.findByTestId("settings-side-nav");
    expect(within(nav).getAllByRole("heading").map((h) => h.textContent)).toEqual(["General", "Clients"]);
    for (const heading of within(nav).getAllByRole("heading")) expect(heading.closest("ul")).toBeNull();
    const rows = (name: string) => within(within(nav).getByRole("list", { name })).getAllByRole("link").map((l) => l.textContent);
    expect(rows("General")).toEqual(expect.arrayContaining(["Configure actions", "Leadwright"]));
    expect(rows("Clients")).toEqual(["Clients", "Claude", "Codex"]);
  });

  // @covers FR-01.38
  it("puts each title and its white list or card on one shared panel on a wide screen", async () => {
    renderAt(1440, "/settings/claude");
    const nav = await screen.findByTestId("settings-side-nav");
    for (const name of ["General", "Clients"]) {
      const panel = within(nav).getByRole("heading", { name }).parentElement!;
      expect(panel).toHaveClass("settings-group-panel");
      expect(panel).toContainElement(within(nav).getByRole("list", { name }));
    }
    const card = screen.getByTestId("settings-claude");
    const title = within(screen.getByTestId("settings-card-area")).getByRole("heading", { level: 3, name: "Claude" });
    expect(card.parentElement).toHaveClass("settings-group-panel");
    expect(card.parentElement).toContainElement(title);
  });

  // @covers FR-01.38
  it.each([
    ["claude", "Claude", "settings-claude"],
    ["codex", "Codex", "settings-codex"],
  ])("names the %s section on the page, above its card", async (id, name, testId) => {
    renderAt(1440, `/settings/${id}`);
    const card = await screen.findByTestId(testId);
    const area = screen.getByTestId("settings-card-area");
    const heading = within(area).getByRole("heading", { level: 3, name });
    expect(card).toBeVisible();
    expect(heading).toBeVisible();
    expect(card).not.toContainElement(heading);
    expect(heading.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(area).getByRole("heading", { level: 2, name: "Clients" })).toBeVisible();
  });

  // @covers FR-01.38
  it("puts the General heading above a general card, which keeps its own title", async () => {
    renderAt(1440, "/settings/terminal");
    const card = await screen.findByTestId("settings-terminal");
    const heading = within(screen.getByTestId("settings-card-area")).getByRole("heading", { level: 2, name: "General" });
    expect(card).not.toContainElement(heading);
    expect(card.firstElementChild).toHaveTextContent("Terminal");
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


describe("Leadwright discovery in Settings", () => {
  beforeEach(() => {
    server.use(http.get("/api/org/org-chart", () => HttpResponse.json({ error: "leadwright_absent" }, { status: 404 })));
  });

  // @covers FR-01.38
  it("keeps the row discoverable without probing from a hidden card", async () => {
    const reads = vi.fn();
    server.use(
      http.get("/api/org/org-chart", () => { reads(); return HttpResponse.json({ error: "leadwright_absent" }, { status: 404 }); }),
      http.get("/api/org/assistants/onboarding", () => { reads(); return HttpResponse.json({ setup: "missing" }); }),
    );
    renderAt(820, "/settings");
    const row = await screen.findByTestId("settings-nav-leadwright");
    expect(await screen.findByTestId("settings-reminder-mail")).toBeVisible();
    expect(reads).not.toHaveBeenCalled();
    fireEvent.click(row);
    expect(await screen.findByText("Organisation setup is needed")).toBeVisible();
    expect(reads).toHaveBeenCalledTimes(2);
    expect(row).toHaveAttribute("aria-current", "page");
  });

  // @covers FR-01.38
  it.each([
    ["missing", true, ["daemon-config"], "Organisation setup is needed", "Go to setup"],
    ["missing", false, ["daemon-config"], "Organisation setup is needed", "Open Org"],
    ["ready", true, [], "Ready for the first assistant", "Open Org"],
    ["blocked", false, ["install-missing"], "Leadwright installation unavailable", "Open Org"],
    ["blocked", true, ["credentials"], "Setup could not be confirmed", "Open Org"],
  ] as const)("opens Org for %s (local setup %s)", async (setup, canSetup, findings, title, action) => {
    server.use(http.get("/api/org/assistants/onboarding", () => HttpResponse.json({ setup, canSetup, findings, projects: [] })));
    renderAt(390, "/settings/leadwright");
    expect(await screen.findByText(title)).toBeVisible();
    expect(screen.getByRole("link", { name: action })).toHaveAttribute("href", "/org");
    expect(screen.queryByRole("button", { name: "Set up Leadwright" })).not.toBeInTheDocument();
  });

  it("only discovers learning models in available Leadwright settings", async () => {
    const discovery = vi.fn();
    server.use(
      http.get("/api/org/assistants/onboarding", () => HttpResponse.json({setup:"blocked",canSetup:false,findings:["install-missing"]})),
      http.get("/api/org/assistants/model-catalogue", () => { discovery(); return HttpResponse.json({models:["claude-sonnet-5-6"],pricedModels:["claude-sonnet-5-6"]}); }),
    );
    renderAt(820, "/settings");
    await screen.findByTestId("settings-reminder-mail");
    expect(discovery).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("settings-nav-leadwright"));
    await screen.findByText("Leadwright installation unavailable");
    expect(screen.queryByRole("button",{name:"Default learning model"})).not.toBeInTheDocument();
    expect(discovery).not.toHaveBeenCalled();
  });

  // @covers FR-01.38
  it("distinguishes a broken chart from absence and retries the chart without starting setup", async () => {
    const probe = vi.fn();
    let ok = false;
    server.use(
      http.get("/api/org/org-chart", () => ok
        ? HttpResponse.json({ version: 1, po: "you", leads: {} })
        : HttpResponse.json({ error: "synthetic" }, { status: 502 })),
      http.get("/api/org/assistants/onboarding", () => { probe(); return HttpResponse.error(); }),
    );
    renderAt(1440, "/settings/leadwright");
    expect(await screen.findByRole("alert")).toHaveTextContent("Organisation could not be loaded");
    ok = true;
    fireEvent.click(screen.getByRole("button", { name: "Check again" }));
    expect(await screen.findByText("Organisation available")).toBeVisible();
    expect(probe).not.toHaveBeenCalled();
  });

  // @covers FR-01.73
  it("adds chosen folders only after an explicit save and recovers from an unconfirmed write", async () => {
    const reads = vi.fn();
    const write = vi.fn();
    server.use(
      http.get("/api/org/org-chart", () => HttpResponse.json({ version: 1, po: "you", leads: {} })),
      http.get("/api/org/assistants/onboarding", () => {
        reads();
        return HttpResponse.json({ setup: "ready", findings: [], canSetup: true, projects: [{ id: "studio", name: "Studio" }] });
      }),
      http.post("/api/org/assistants/onboarding/extend", async ({ request }) => {
        write(await request.json());
        return write.mock.calls.length === 1
          ? HttpResponse.json({ setup: "blocked", findings: ["setup-call-failed"] })
          : HttpResponse.json({ setup: "ready", findings: [] });
      }),
    );
    renderAt(1440, "/settings/leadwright");
    const open = await screen.findByRole("button", { name: "Add skill and project folders" });
    expect(reads).not.toHaveBeenCalled();
    fireEvent.click(open);
    const skill = await screen.findByLabelText("Additional skill search folders");
    const add = screen.getByRole("button", { name: "Add folders" });
    expect(add).toBeDisabled();
    fireEvent.change(skill, { target: { value: "C:/Skills" } });
    fireEvent.change(screen.getByLabelText("Additional local project folders"), { target: { value: "C:/Other" } });
    fireEvent.click(screen.getByRole("checkbox", { name: "Studio" }));
    expect(write).not.toHaveBeenCalled();
    fireEvent.click(add);
    expect(await screen.findByText(/did not confirm the request/)).toBeVisible();
    expect(add).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Check again" }));
    await waitFor(() => expect(add).toBeEnabled());
    expect(reads).toHaveBeenCalledTimes(2);
    expect(skill).toHaveValue("C:/Skills");
    fireEvent.click(add);
    expect(await screen.findByText(/restart it in Org/)).toBeVisible();
    expect(write.mock.calls).toEqual(Array(2).fill([{ skillRoots: ["C:/Skills"], projectIds: ["studio"], projectFolders: ["C:/Other"] }]));
    expect(skill).toHaveValue("");
    fireEvent.click(screen.getByRole("button", { name: "Close folder settings" }));
    expect(screen.queryByRole("form")).not.toBeInTheDocument();
  });

  // @covers FR-01.73
  it("explains which connections can add folders and hides controls on an unsupported connection", async () => {
    server.use(http.get("/api/org/assistants/onboarding", () =>
      HttpResponse.json({ setup: "ready", findings: [], canSetup: false, projects: [] })));
    renderAt(390, "/settings/leadwright");
    fireEvent.click(await screen.findByRole("button", { name: "Add skill and project folders" }));
    expect(await screen.findByText(/Tailscale HTTPS address/)).toBeVisible();
    expect(screen.queryByRole("button", { name: "Add folders" })).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Additional local project folders")).not.toBeInTheDocument();
  });

  // @covers FR-01.38
  it("retries setup status from an error without a write, then shows the first-assistant entry", async () => {
    const write = vi.fn();
    let ok = false;
    server.use(
      http.get("/api/org/assistants/onboarding", () => ok
        ? HttpResponse.json({ setup: "ready", findings: [], canSetup: true, projects: [] })
        : HttpResponse.error()),
      http.post("/api/org/assistants/onboarding", () => { write(); return HttpResponse.error(); }),
    );
    renderAt(1440, "/settings/leadwright");
    expect(await screen.findByRole("alert")).toHaveTextContent("Setup status could not be checked");
    ok = true;
    fireEvent.click(screen.getByRole("button", { name: "Check again" }));
    expect(await screen.findByText("Ready for the first assistant")).toBeVisible();
    expect(write).not.toHaveBeenCalled();
  });
});
